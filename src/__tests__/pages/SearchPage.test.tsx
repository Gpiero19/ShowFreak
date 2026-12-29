import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import api from '../../services/api'
import SearchPage from '../../pages/SearchPage'

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }))

const searchUrls = () =>
  vi.mocked(api.get).mock.calls.map(c => c[0]).filter(url => url.startsWith('/content/search'))

const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}><SearchPage /></MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.get).mockImplementation(async (url: string) => ({
    data: url.startsWith('/preferences')
      ? { success: true, data: [] }
      : {
          success: true,
          data: {
            data: [{ externalId: '1', contentType: 'tv', title: 'Succession', posterPath: null, voteAverage: 8, releaseYear: 2018 }],
            pagination: { page: 1, limit: 20, total: 60, totalPages: 3 },
          },
        },
  }))
})

describe('SearchPage', () => {
  it('sends one request after typing stops, not one per keystroke', async () => {
    renderAt('/search')
    await userEvent.type(screen.getByLabelText('Search movies and TV shows'), 'succession')

    expect(await screen.findByRole('link', { name: 'Succession' })).toBeInTheDocument()
    expect(searchUrls()).toEqual(['/content/search?q=succession&page=1'])
  })

  it('restores the search from the URL and pages through one content type', async () => {
    renderAt('/search?q=succession&type=tv&page=2')
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }))

    await waitFor(() => expect(searchUrls()).toContain('/content/search?q=succession&page=3&type=tv'))
    expect(searchUrls()[0]).toBe('/content/search?q=succession&page=2&type=tv')
  })
})
