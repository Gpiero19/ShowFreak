import { useState, useEffect } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import styles from './AuthPage.module.css'

const DEMO = { email: 'demo@showfreak.com', password: 'demo1234' }
const SLOW_START_MS = 4000

export default function AuthPage() {
  useEffect(() => { document.title = 'ShowFreak — Track what you watch' }, [])
  const [isLogin, setIsLogin] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [error, setError] = useState('')
  const [isPending, setIsPending] = useState(false)
  const [isSlow, setIsSlow] = useState(false)
  const { login, register, isAuthenticated } = useAuth()
  const navigate = useNavigate()

  // The free-tier API sleeps when idle, so tell visitors why the first request can be slow
  useEffect(() => {
    if (!isPending) return
    const timer = setTimeout(() => setIsSlow(true), SLOW_START_MS)
    return () => {
      clearTimeout(timer)
      setIsSlow(false)
    }
  }, [isPending])

  const enter = async (authenticate: () => Promise<void>) => {
    setError('')
    setIsPending(true)
    try {
      await authenticate()
      navigate('/')
    } catch (err) {
      const message = (err as { response?: { data?: { error?: string } } }).response?.data?.error
      setError(message || 'Could not reach the server. Please try again.')
    } finally {
      setIsPending(false)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void enter(() => (isLogin ? login({ email, password }) : register({ email, password, username })))
  }

  if (isAuthenticated) return <Navigate to="/" replace />

  return (
    <main className={styles.page}>
      <section className={styles.intro}>
        <span className={styles.logo}>
          <img src="/ShowFreak.png" alt="ShowFreak" />
        </span>
        <h1>Track what you watch. Find what to watch next.</h1>
        <p className={styles.lead}>
          Build a library of movies and TV shows, rate them, and get recommendations that tell you
          which of your favorites they came from.
        </p>
        <button
          type="button"
          className={styles.primary}
          disabled={isPending}
          onClick={() => void enter(() => login(DEMO))}
        >
          {isPending ? 'Opening…' : 'Enter demo'}
        </button>
        <p className={styles.hint}>No sign-up needed. Opens a shared account with a ready-made library.</p>
        <div role="status">
          {isSlow && <p className={styles.hint}>Waking up the server. The first visit can take up to a minute.</p>}
        </div>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </section>

      <section className={styles.panel} aria-labelledby="auth-heading">
        <h2 id="auth-heading">{isLogin ? 'Login' : 'Register'}</h2>
        <form onSubmit={handleSubmit}>
          {!isLogin && (
            <label>
              Username
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                minLength={2}
                required
              />
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              aria-describedby={isLogin ? undefined : 'password-hint'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
          </label>
          {!isLogin && <p id="password-hint" className={styles.hint}>Minimum 8 characters</p>}
          <button type="submit" className={styles.secondary} disabled={isPending}>
            {isLogin ? 'Login' : 'Register'}
          </button>
        </form>
        <button type="button" className={styles.switch} onClick={() => setIsLogin(!isLogin)}>
          {isLogin ? 'Need an account? Register' : 'Have an account? Login'}
        </button>
      </section>

      <img
        className={styles.preview}
        src="/preview.webp"
        alt="ShowFreak home page: recommended titles, each naming the watched title it is based on"
        width="1280"
        height="800"
      />
    </main>
  )
}
