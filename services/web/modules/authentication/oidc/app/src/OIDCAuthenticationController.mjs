import { enabled, cubeSession } from '../../../../../cube.mjs'
import logger from '@overleaf/logger'
import jwt from 'jsonwebtoken'
import passport from 'passport'
import Settings from '@overleaf/settings'
import AuthenticationController from '../../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import AsyncFormHelper from '../../../../../app/src/Features/Helpers/AsyncFormHelper.mjs'
import Errors from '../../../../../app/src/Features/Errors/Errors.js'
import HttpErrorHandler from '../../../../../app/src/Features/Errors/HttpErrorHandler.mjs'
import { endSession } from '../../../logout.mjs'
import { logLogout } from '../../../auditLog.mjs'
import { emailOnAnotherAccountInfo } from '../../../utils.mjs'
import ThirdPartyIdentityManager from '../../../../../app/src/Features/User/ThirdPartyIdentityManager.mjs'
import OIDCAuthenticationManager from './OIDCAuthenticationManager.mjs'

// Keep the stable issuer, confidential token exchange and providerId.
// Select only configured browser endpoints, never interpolate a request header.
const cubeEntries = ['INTERNAL', 'EXTERNAL'].flatMap(side => {
  const domain = process.env[`CUBE_${side}_DOMAIN`]
  if (!domain) return []
  const suffix = (process.env.CUBE_HOST_SUFFIX || '') + '.' + domain
  const host = process.env[`CUBE_${side}_HOST`] || 'overleaf' + suffix
  return [{ host, site: 'https://' + host, id: 'https://id' + suffix, strategy: 'cube-' + domain }]
})

function browserEntry(req) {
  const entry = cubeEntries.find(item => item.host === req.headers.host)
  const url = process.env.OVERLEAF_OIDC_LOGOUT_URL
  if (entry) return { ...entry, logout: url && entry.id + new URL(url).pathname }
  return { strategy: 'openidconnect', site: Settings.siteUrl, logout: url }
}

const OIDCAuthenticationController = {
  cubeEntries,
  passportLogin(req, res, next) {
    if (enabled && req.query.intent === 'link') return res.sendStatus(403)
    req.session.intent = req.query.intent
    passport.authenticate(browserEntry(req).strategy)(req, res, next)
  },
  passportLoginCallback(req, res, next) {
    if (enabled && req.session.intent === 'link') return res.sendStatus(403)
    passport.authenticate(
      browserEntry(req).strategy,
      { keepSessionInfo: true },
      async function (err, user, info) {
        if (err) {
          return next(err)
        }
        if(req.session.intent === 'link') {
          delete req.session.intent
// After linking, log out from the OIDC provider and redirect back to '/user/settings'.
// Keycloak supports this; Authentik does not (yet).
          const logoutUrl = browserEntry(req).logout
          const redirectUri = `${browserEntry(req).site.replace(/\/+$/, '')}/user/settings`
          return res.redirect(`${logoutUrl}?id_token_hint=${info.idToken}&post_logout_redirect_uri=${encodeURIComponent(redirectUri)}`)
	}
        if (user) {
          req.session.idToken = info.idToken
          user.externalAuth = 'oidc'
          // `user` is either a user object or false
          AuthenticationController.setAuditInfo(req, {
            method: 'OIDC login',
          })
          try {
            await AuthenticationController.promises.finishLogin(user, req, res)
          } catch (err) {
            return next(err)
          }
        } else {
          if (enabled && info?.cubeEmailConflict === true) {
            res.set('Cache-Control', 'no-store')
            res.set('Referrer-Policy', 'no-referrer')
            return res.status(409).render('user/cube-email-conflict', {
              title: 'cube_email_conflict_title',
            })
          }
          if (info.redir != null) {
            await endSession(req)
            return res.redirect(info.redir)
          } else if (info.status === 409) {
            return HttpErrorHandler.conflict(req, res, info.text)
          } else {
            res.status(info.status || 401)
            delete info.status
            const body = { message: info }
            return res.json(body)
          }
        }
      }
    )(req, res, next)
  },
  async doPassportLogin(req, issuer, uiProfile, idProfile, context, idToken, accessToken, refreshToken, params, done) {
    // The 10-arg form is the only one where passport-openidconnect exposes the raw
    // userinfo claims (uiProfile._json), which non-standard admin claims live in
    // passport-openidconnect checked the ID token but keeps few of its claims;
    // some, such as Entra's xms_edov, are not in userinfo
    const profile = { ...idProfile, ...uiProfile, idTokenClaims: jwt.decode(idToken) }
    let user, info
    try {
      if(req.session.intent === 'link') {
        ;({ user, info } = await OIDCAuthenticationController._doLink(
          req,
          profile
        ))
      } else {
        ;({ user, info } = await OIDCAuthenticationController._doLogin(
          req,
          profile
        ))
      }
    } catch (error) {
      return done(error)
    }
    if (user) {
      info = {
        ...(info || {}),
        idToken: idToken
      }
    }
    return done(null, user, info)
  },
  async _doLogin(req, profile) {
    const { fromKnownDevice } = AuthenticationController.getAuditInfo(req)
    const auditLog = {
      ipAddress: req.ip,
      info: { method: 'OIDC login', fromKnownDevice },
    }

    let user
    try {
      user = await OIDCAuthenticationManager.promises.findOrCreateUser(profile, auditLog)
    } catch (error) {
      if (error instanceof Errors.EmailExistsError) {
        if (enabled) return { user: false, info: { cubeEmailConflict: true } }
        return { user: false, info: emailOnAnotherAccountInfo(req) }
      }
      if (error instanceof Errors.UnconfirmedEmailError) {
        return {
          user: false,
          info: {
            status: 409,
            type: 'error',
            text: req.i18n.translate('email_already_registered_sso'),
          },
        }
      }
      logger.debug({ email : profile.emails[0].value }, `OIDC login failed: ${error}`)
      return {
        user: false,
        info: {
          type: 'error',
          text: error.message,
          status: 500,
        },
      }
    }
    if (user) {
      return { user, info: undefined }
    } else { // user account is not created
      logger.debug({ email : profile.emails[0].value }, 'OIDC JIT account creation is not allowed for this email')
      return {
        user: false,
        info: {
          redir: '/',
          status: 401,
        },
      }
    }
  },
  async _doLink(req, profile) {
    const { user: { _id: userId }, ip } = req
    try {
      const auditLog = {
        ipAddress: ip,
        initiatorId: userId,
      }
      await OIDCAuthenticationManager.promises.linkAccount(userId, profile, auditLog)
    } catch (error) {
      logger.error(error.info, error.message)
      return {
        user: true,
        info: {
          type: 'error',
          text: error.message,
          status: 200,
        },
      }
    }
    return { user: true, info: undefined }
  },
  async unlinkAccount(req, res, next) {
    if (enabled) return res.sendStatus(403)
    try {
      const { user: { _id: userId }, body: { providerId }, ip } = req
      const auditLog = {
        ipAddress: ip,
        initiatorId: userId,
      }
      await ThirdPartyIdentityManager.promises.unlink(userId, providerId, auditLog)
      return res.status(200).end()
    } catch (error) {
      logger.error(error.info, error.message)
      return res.status(500).json({
        user: false,
        info: {
          type: 'error',
          text: 'Can not unlink account',
          status: 500,
        }
      })
    }
  },
  async passportLogout(req, res, next) {
// TODO: instead of storing idToken in session, use refreshToken to obtain a new idToken?
    if (enabled) {
      if (!await cubeSession(req.session, 'logout')) return res.sendStatus(503)
      logLogout(req)
      await endSession(req)
      return AsyncFormHelper.redirect(req, res, '/login')
    }
    const idTokenHint = req.session.idToken
    logLogout(req)
    await endSession(req)
    const logoutUrl = browserEntry(req).logout
    const redirectUri = browserEntry(req).site
    AsyncFormHelper.redirect(req, res, `${logoutUrl}?id_token_hint=${idTokenHint}&post_logout_redirect_uri=${encodeURIComponent(redirectUri)}`)
  },
  passportLogoutCallback(req, res, next) {
    const redirectUri = browserEntry(req).site
    res.redirect(redirectUri)
  },
}
export default OIDCAuthenticationController
