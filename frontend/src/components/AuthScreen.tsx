import { useState, type FormEvent } from 'react'
import {
  clearStoredTokens,
  errorMessage,
  getCurrentUser,
  login,
  register,
  storeTokens,
  type UserProfile,
} from '../api/auth'

type AuthScreenProps = {
  initialMessage: string
  onAuthenticated: (profile: UserProfile) => void
}

export function AuthScreen({ initialMessage, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)

  const changeMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode)
    setError('')
    setConfirmation('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setConfirmation('')
    setBusy(true)

    try {
      if (mode === 'register') {
        const result = await register(name.trim(), email.trim(), password)
        setConfirmation(result.message)
        setPassword('')
        return
      }

      const tokens = await login(email.trim(), password)
      try {
        storeTokens(tokens)
      } catch (storageError) {
        clearStoredTokens()
        throw storageError
      }
      try {
        const profile = await getCurrentUser(tokens.access_token)
        onAuthenticated(profile)
      } catch (requestError) {
        clearStoredTokens()
        throw requestError
      }
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro" aria-label="About CivicFix">
        <div className="brand auth-brand">
          <div className="brand-mark" aria-hidden="true"><span /></div>
          <span>CivicFix</span>
        </div>
        <div className="auth-intro-copy">
          <p className="eyebrow">Your neighborhood, heard</p>
          <h1>Small actions make a better city.</h1>
          <p>Report local issues, follow their progress, and help your community thrive.</p>
        </div>
        <div className="auth-intro-note">
          <span aria-hidden="true">✦</span>
          <p>One thoughtful report can make a real difference on your street.</p>
        </div>
      </section>

      <section className="auth-panel" aria-labelledby="auth-heading">
        <div className="auth-card">
          <p className="eyebrow">{mode === 'login' ? 'Welcome back' : 'Join your community'}</p>
          <h2 id="auth-heading">{mode === 'login' ? 'Sign in to CivicFix' : 'Create your account'}</h2>
          <p className="auth-subtitle">
            {mode === 'login'
              ? 'Your local updates are right where you left them.'
              : 'Get started by creating a resident account.'}
          </p>

          <div className="auth-tabs" aria-label="Account options">
            <button
              type="button"
              aria-pressed={mode === 'login'}
              className={mode === 'login' ? 'auth-tab auth-tab-active' : 'auth-tab'}
              onClick={() => changeMode('login')}
            >
              Sign in
            </button>
            <button
              type="button"
              aria-pressed={mode === 'register'}
              className={mode === 'register' ? 'auth-tab auth-tab-active' : 'auth-tab'}
              onClick={() => changeMode('register')}
            >
              Create account
            </button>
          </div>

          {confirmation && (
            <div className="auth-message auth-success" role="status">
              {confirmation}
              <span>Please sign in after completing any required email confirmation.</span>
            </div>
          )}
          {initialMessage && !error && !confirmation && (
            <div className="auth-message auth-error" role="alert">{initialMessage}</div>
          )}
          {error && <div className="auth-message auth-error" role="alert">{error}</div>}

          <form className="auth-form" onSubmit={submit}>
            {mode === 'register' && (
              <label>
                <span>Your name</span>
                <input
                  type="text"
                  name="name"
                  autoComplete="name"
                  maxLength={100}
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Anita Rao"
                />
              </label>
            )}
            <label>
              <span>Email address</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <label>
              <span>Password</span>
              <input
                type="password"
                name="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={8}
                maxLength={128}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
              />
            </label>
            <button className="primary-button auth-submit" type="submit" disabled={busy}>
              {busy
                ? (mode === 'login' ? 'Signing in…' : 'Creating account…')
                : (mode === 'login' ? 'Sign in' : 'Create account')}
            </button>
          </form>

          <p className="auth-footnote">
            {mode === 'login' ? 'New to CivicFix?' : 'Already have a CivicFix account?'}
            {' '}
            <button type="button" onClick={() => changeMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
        </div>
        <p className="auth-privacy-note">Your community account is managed securely by CivicFix.</p>
      </section>
    </main>
  )
}
