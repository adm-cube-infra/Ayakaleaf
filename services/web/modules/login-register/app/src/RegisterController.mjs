import Path from 'path'
import logger from '@overleaf/logger'
import UserRegistrationHandler from '../../../../app/src/Features/User/UserRegistrationHandler.mjs'
import AuthenticationManager from '../../../../app/src/Features/Authentication/AuthenticationManager.mjs'
import EmailHelper from '../../../../app/src/Features/Helpers/EmailHelper.mjs'
import HaveIBeenPwned from '../../../../app/src/Features/Authentication/HaveIBeenPwned.mjs'
import UserAuditLogHandler from '../../../../app/src/Features/User/UserAuditLogHandler.mjs'
import UserGetter from '../../../../app/src/Features/User/UserGetter.mjs'
import { isFamilyNameFirst } from '../../../../app/src/Features/User/UserName.mjs'
import { sanitizeControlCharacters } from '../../../../app/src/infrastructure/Sanitize.mjs'
import { MAX_NAME_LENGTH } from '../../../../app/src/models/User.mjs'

// The new account goes on its own audit log, as an account made at a first
// SSO login: nobody else asked for it
function logAccountCreated(req, user) {
  UserAuditLogHandler.addEntryInBackground(
    user._id,
    'create-account',
    user._id,
    req.ip,
    {}
  )
}

// OVERLEAF_ALLOW_PUBLIC_REGISTRATION starting with '@' lists the domains that
// can sign up with an activation email, separated by commas:
// '@example.com' only that domain, '@*.example.com' only its subdomains,
// '@*' any domain
function isAllowedDomain(domain) {
  return process.env.OVERLEAF_ALLOW_PUBLIC_REGISTRATION.split(',')
    .map(pattern => pattern.trim().replace(/^@/, '').toLowerCase())
    .filter(Boolean)
    .some(pattern => {
      if (pattern === '*') return true
      if (pattern.startsWith('*.')) return domain.endsWith(pattern.slice(1))
      return domain === pattern
    })
}

function requireRegistrationName() {
  return process.env.OVERLEAF_REQUIRE_REGISTRATION_NAME === 'true'
}

function readRegistrationName(req, res) {
  const required = requireRegistrationName()

  const name = {}
  for (const field of ['first_name', 'last_name']) {
    const value = req.body[field]
    const raw = typeof value === 'string' ? value : ''
    const trimmed = raw.trim()
    const normalized = /[^\s\p{Cc}\p{Cf}]/u.test(trimmed)
      ? sanitizeControlCharacters(trimmed)
      : ''
    const invalid =
      (value != null && typeof value !== 'string') ||
      raw.length > MAX_NAME_LENGTH ||
      normalized.length > MAX_NAME_LENGTH
    if (invalid || (required && !normalized)) {
      const t = req.i18n.translate
      const error = invalid ? 'invalid_request' : 'this_field_is_required'
      res.status(400).json({
        message: { type: 'error', text: `${t(field)}: ${t(error)}` },
      })
      return null
    }
    if (normalized) name[field] = normalized
  }
  return name
}

export default {
  async registerPage(req, res, next) {
    // Check if the user is already logged in
    if (req.user != null) {
      return res.redirect(`/`)
    }

    const showPasswordField = process.env.OVERLEAF_ALLOW_PUBLIC_REGISTRATION === 'true'

    // If not logged in, render the registration page
    const __dirname = Path.dirname(new URL(import.meta.url).pathname)
    res.render(Path.resolve(__dirname, '../views/user/register'), {
      showPasswordField,
      requireName: requireRegistrationName(),
      familyNameFirst: isFamilyNameFirst(req.language),
      maxNameLength: MAX_NAME_LENGTH,
      csrfToken: req.csrfToken(),
    })
  },

  // Deal with user registration requests via email
  async registerWithEmail(req, res, next) {
    const { email } = req.body
    if (email == null || email === '') {
      return res.sendStatus(422) // Unprocessable Entity
    }
    const name = readRegistrationName(req, res)
    if (name == null) return

    // Validate email format before attempting to register the user
    const invalidEmail = AuthenticationManager.validateEmail(email)
    if (invalidEmail) {
      return res.status(400).json({
        message: {
          type: 'error',
          text: req.i18n.translate('email_address_is_invalid'),
        }
      })
    }

    const domain = EmailHelper.getDomain(email)
    if (domain == null || !isAllowedDomain(domain)) {
      return res.status(400).json({
        message: req.i18n.translate('registration_email_domain_not_allowed'),
      })
    }

    // core only sends the activation email again to an address that has an
    // account, looked up as core's registerNewUser does
    const existing = await UserGetter.promises.getUserByAnyEmail(
      EmailHelper.parseEmail(email),
      { _id: 1 }
    )
    UserRegistrationHandler.registerNewUserAndSendActivationEmail(
      EmailHelper.parseEmail(email),
      name,
      req.language,
      (error, user, setNewPasswordUrl) => {
        if (error != null) {
          return next(error)
        }
        if (!existing) logAccountCreated(req, user)
        return res.status(200).json({
          message: req.i18n.translate('registration_activation_email_sent'),
        })
      }
    )
  },

  // Deal with user registration requests via username and password
  async registerWithUsernameAndPassword(req, res, next) {
    const { email, password } = req.body
    if (email == null || email === '' || password == null || password === '') {
      return res.sendStatus(422) // Unprocessable Entity
    }
    const name = readRegistrationName(req, res)
    if (name == null) return

    // Validate email and password format before attempting to register the user
    const invalidEmail = AuthenticationManager.validateEmail(email)
    if (invalidEmail) {
      return res.status(400).json({
        message: {
          type: 'error',
          text: req.i18n.translate('email_address_is_invalid'),
        }
      })
    }

    const invalidPassword = AuthenticationManager.validatePassword(password, email)
    if (invalidPassword) {
      return res.status(400).json({
        message: AuthenticationManager.getMessageForInvalidPasswordError(
          invalidPassword,
          req
        ),
      })
    }

    // Check if the password has been seen in a data breach before allowing the user to register with it
    let isPasswordReused
    try {
      isPasswordReused = await HaveIBeenPwned.promises.checkPasswordForReuse(password)
    } catch (error) {
      logger.error({ err: error }, 'Error checking password against HaveIBeenPwned')
    }

    if (isPasswordReused) {
      return res.status(400).json({
        message: {
          type: 'error',
          key: 'password-must-be-strong',
          text: req.i18n.translate('registration_password_breached'),
        }
      })
    }

    const userDetails = {
      email: email,
      password: password,
      analyticsId: crypto.randomUUID(),
      ...name,
    }

    UserRegistrationHandler.registerNewUser(
      userDetails,
      (error, user) => {
        if (error != null) {
          logger.debug({ err: error }, 'error registering user')
          return res.status(400).json({
            message:
              error.message === 'EmailAlreadyRegistered'
                ? req.i18n.translate('email_already_registered')
                : req.i18n.translate('error_performing_request'),
          })
        }

        // Registration successful
        logAccountCreated(req, user)
        return res.json(
          {
            redir: '/login',
          }
        )
      }
    )

  }
}

