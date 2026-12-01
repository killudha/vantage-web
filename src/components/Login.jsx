import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { API_URL } from '../config.js';
import '../styles/Login.css';
import { FiMail, FiLock, FiEyeOff, FiEye, FiMoon, FiSun } from 'react-icons/fi';

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('vantage_theme') === 'dark');

  useEffect(() => {
    localStorage.setItem('vantage_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const togglePasswordVisibility = () => {
    setShowPassword((prev) => !prev);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const response = await axios.post(`${API_URL}/api/auth/login`, {
        email,
        password
      });

      if (response.data?.success) {
        localStorage.setItem('vantage_token', response.data.token);
        const resolvedUsername =
          response.data.user?.displayName ||
          response.data.user?.name ||
          response.data.user?.email ||
          email;
        localStorage.setItem('vantage_username', resolvedUsername);

        window.location.href = '/';
      } else {
        setError(response.data?.message || 'Login gagal. Silakan coba lagi.');
      }
    } catch (err) {
      if (!err.response) {
        setError('Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.');
      } else if (err.response.status === 400 || err.response.status === 401) {
        setError('Email atau password tidak valid.');
      } else {
        setError('Terjadi kesalahan pada server. Coba lagi nanti.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-wrapper" data-theme={darkMode ? 'dark' : 'light'}>
      <div className="login-ambient-orb orb-top" aria-hidden="true" />
      <div className="login-ambient-orb orb-bottom" aria-hidden="true" />

      <button
        type="button"
        className="login-theme-toggle"
        onClick={() => setDarkMode((prev) => !prev)}
        title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        aria-label="Toggle Theme"
      >
        {darkMode ? <FiSun size={16} /> : <FiMoon size={16} />}
      </button>

      <div className="login-card">
        <div className="login-brand-header">
          <div className="logo-circle">
            <span className="logo-text">VANTAGE</span>
          </div>
          <span className="login-eyebrow">PROJECT DASHBOARD</span>
        </div>

        <form className="login-form" onSubmit={handleLogin}>
          {error && (
            <div role="alert" className="login-error-banner">
              {error}
            </div>
          )}

          <div className="input-group">
            <label htmlFor="login-email" className="input-label">Email</label>
            <div className="input-field">
              <FiMail className="field-icon" />
              <input
                id="login-email"
                type="email"
                placeholder="nama@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>
          </div>

          <div className="input-group">
            <label htmlFor="login-password" className="input-label">Password</label>
            <div className="input-field">
              <FiLock className="field-icon" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Masukkan password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={togglePasswordVisibility}
                aria-label="Toggle password visibility"
              >
                {showPassword ? (
                  <FiEye className="field-icon toggle-icon" />
                ) : (
                  <FiEyeOff className="field-icon toggle-icon" />
                )}
              </button>
            </div>
          </div>

          <button type="submit" className="login-btn" disabled={isLoading}>
            {isLoading ? 'Memeriksa...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default Login;