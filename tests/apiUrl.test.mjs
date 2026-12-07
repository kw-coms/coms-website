import test from 'node:test'
import assert from 'node:assert/strict'
import { apiUrl } from '../src/services/apiClient.ts'

test('backend paths use the API base and runner paths stay on the site', () => {
  assert.equal(apiUrl('/api/auth/me', '/api'), '/api/auth/me')
  assert.equal(apiUrl('/community/posts', '/api/'), '/api/community/posts')
  assert.equal(apiUrl('/api/auth/me', ''), '/api/auth/me')
  // Production builds with VITE_API_BASE_URL=/api; the runner is not behind the backend.
  assert.equal(apiUrl('/study/api/club', '/api'), '/study/api/club')
  assert.equal(apiUrl('/study/api/run', 'https://api.example.com/api'), '/study/api/run')
})
