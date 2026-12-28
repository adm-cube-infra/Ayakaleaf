import { enabled as cubeEnabled } from '../../../../../cube.mjs'
import crypto from 'node:crypto'
import Settings from '@overleaf/settings'
import UserCreator from '../../../../../app/src/Features/User/UserCreator.mjs'
import UserGetter from '../../../../../app/src/Features/User/UserGetter.mjs'
import ThirdPartyIdentityManager from '../../../../../app/src/Features/User/ThirdPartyIdentityManager.mjs'
import { ParallelLoginError } from '../../../../../app/src/Features/Authentication/AuthenticationErrors.mjs'
import { User } from '../../../../../app/src/models/User.mjs'
import Errors from '../../../../../app/src/Features/Errors/Errors.js'
import {
  accountBeforeLogin,
  logLoginChanges,
  logLoginEntry,
} from '../../../auditLog.mjs'

// OIDC's email_verified, a string in Amazon Cognito's userinfo, or Microsoft
// Entra's xms_edov, true or "1", which Entra sends in the ID token only. Claims
// vouch only for the email next to them, in userinfo or in the ID token.
function emailVerifiedByIdP(profile) {
  const email = profile.emails[0].value
  return [profile._json, profile.idTokenClaims].some(
    claims =>
      claims?.email === email &&
      (claims.email_verified === true ||
        claims.email_verified === 'true' ||
        claims.xms_edov === true ||
        claims.xms_edov === '1')
  )
}

const OIDCAuthenticationManager = {
  async findOrCreateUser(profile, auditLog) {
    const {
      attUserId,
      attAdmin,
      valAdmin,
      updateUserDetailsOnLogin,
      providerId,
    } = Settings.oidc
    // Lowercase like LDAP and SAML; the OIDC id and the admin match keep the
    // email as sent, so existing links and settings still match
    const email = profile.emails[0].value.toLowerCase()
    const oidcUserId = (attUserId === 'email') ? profile.emails[0].value : profile[attUserId]
    const firstName = profile.name?.givenName || ""
    const lastName  = profile.name?.familyName || ""
    let isAdmin = false
    if (attAdmin && valAdmin) {
      if (attAdmin === 'email') {
        isAdmin = (profile.emails[0].value === valAdmin)
      } else {
        const adminClaim = profile[attAdmin] ?? profile._json?.[attAdmin]
        isAdmin = Array.isArray(adminClaim)
          ? adminClaim.includes(valAdmin)
          : adminClaim === valAdmin
      }
    }
    const oidcUserData = null // Possibly it can be used later
    let user
    try {
      user = await ThirdPartyIdentityManager.promises.login(providerId, oidcUserId, oidcUserData)
    } catch {
      user = await User.findOne({ email }).exec()
      // Only IAM can link an existing account in Cube mode, even with verified email.
      if (user && cubeEnabled) throw new Errors.EmailExistsError()
      // Other OIDC providers must vouch for the exact email before linking.
      if (user && !emailVerifiedByIdP(profile)) {
        throw new Errors.UnconfirmedEmailError()
      }
      if (!user) {
        const allowedDomains = Settings.oidc.allowedOIDCEmailDomains
        if (
          allowedDomains &&
          !allowedDomains.some(pattern => {
            const domain = email.split('@')[1]
            if (pattern.startsWith('*.')) {
              const base = pattern.slice(2)
              return domain.endsWith(`.${base}`)
            }
            return domain === pattern
          })
        ) {
          return null
        }
        await UserGetter.promises.ensureUniqueEmailAddress(email)
        user = await UserCreator.promises.createNewUser(
          {
            email: email,
            first_name: firstName,
            last_name: lastName,
            isAdmin: isAdmin,
            holdingAccount: false,
            analyticsId: crypto.randomUUID(),
          }
        )
        await logLoginEntry(user, 'create-account', auditLog, {
          isAdmin: Boolean(user.isAdmin),
        })
      }
//    const alreadyLinked = user.thirdPartyIdentifiers.some(item => item.providerId === providerId)
//    if (!alreadyLinked) {
        auditLog.initiatorId = user._id
        await ThirdPartyIdentityManager.promises.link(user._id, providerId, oidcUserId, oidcUserData, auditLog)
        await User.updateOne(
          { _id: user._id, 'emails.email': email },
          { $set : {
             'emails.$.confirmedAt': Date.now(), //email of external user is confirmed
            },
          }
        ).exec()
//    } else {
//      throw new Error(`Overleaf user ${user.email} is already linked to another ${providerId} user`)
//    }
    }

    const before = accountBeforeLogin(user)
    let userDetails = updateUserDetailsOnLogin ? { first_name : firstName, last_name: lastName } : {}
    if (attAdmin && valAdmin) {
      user.isAdmin = isAdmin
      userDetails.isAdmin = isAdmin
    }
    const result = await User.updateOne(
      { _id: user._id, loginEpoch: user.loginEpoch }, { $inc: { loginEpoch: 1 }, $set: userDetails },
      {}
    ).exec()

    if (result.modifiedCount !== 1) {
      throw new ParallelLoginError()
    }
    await logLoginChanges(user, before, userDetails, auditLog)
    return user
  },
  async linkAccount(userId, profile, auditLog) {
    const {
      attUserId,
      providerId,
    } = Settings.oidc
    const oidcUserId = (attUserId === 'email') ? profile.emails[0].value : profile[attUserId]
    const oidcUserData = null // Possibly it can be used later
    await ThirdPartyIdentityManager.promises.link(userId, providerId, oidcUserId, oidcUserData, auditLog)
  },
}

export default {
  promises: OIDCAuthenticationManager,
}
