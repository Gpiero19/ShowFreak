import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import api from '../../services/api'
import LibraryPage from '../../pages/LibraryPage'
import DetailsPage from '../../pages/DetailsPage'

// Mocks the HTTP layer only, so the real hooks and pages have to agree on data shapes.
vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const dislike = {
  id: 'pref-1',
  externalId: '1858',
  contentType: 'movie',
  dislikeReason: null,
  title: 'Transformers',
  posterPath: null,
  releaseYear: 2007,
}

const libraryItem = {
  id: 'item-1',
  externalId: '550',
  contentType: 'movie',
  status: 'watched',
  personalRating: null,
  notes: null,
  title: 'Fight Club',
  posterPath: null,
  voteAverage: 8.4,
  releaseYear: 1999,
  genres: [18],
}

const details = { ...dislike, voteAverage: 6.9, overview: 'Robots.', genres: ['Action'] }

let libraryItems: unknown[] = []

beforeEach(() => {
  vi.clearAllMocks()
  libraryItems = [libraryItem]
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url.startsWith('/preferences')) return { data: { success: true, data: [dislike] } }
    if (url.includes('/similar')) return { data: { success: true, data: [] } }
    if (url.startsWith('/content')) return { data: { success: true, data: details } }
    return {
      data: {
        success: true,
        data: { data: libraryItems, pagination: { page: 1, limit: 20, total: 45, totalPages: 3 } },
      },
    }
  })
})

const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/details/:id" element={<DetailsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

const lastLibraryUrl = () =>
  vi.mocked(api.get).mock.calls.map(c => c[0]).filter(url => url.startsWith('/library')).at(-1)

describe('LibraryPage', () => {
  it('lists disliked titles in the Disliked tab', async () => {
    renderAt('/library')
    await userEvent.click(screen.getByRole('button', { name: /Disliked/ }))
    expect(await screen.findByText('Transformers')).toBeInTheDocument()
  })

  it('requests the next page, and returns to page 1 when a filter changes', async () => {
    renderAt('/library')
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastLibraryUrl()).toContain('page=2'))

    await userEvent.selectOptions(screen.getByLabelText('Genre'), 'Drama')
    await waitFor(() => expect(lastLibraryUrl()).toMatch(/page=1&.*genre=18/))
  })

  it('sends the chosen sort order', async () => {
    renderAt('/library')
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'Title A–Z')
    await waitFor(() => expect(lastLibraryUrl()).toContain('sort=title&order=asc'))
  })
})

describe('DetailsPage', () => {
  it('offers to remove the dislike when the title is already disliked', async () => {
    libraryItems = []
    renderAt('/details/1858?type=movie')
    expect(await screen.findByRole('button', { name: 'Remove from Dislikes' })).toBeInTheDocument()
  })

  it('tells the user when saving fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(api.patch).mockRejectedValue(new Error('boom'))
    renderAt('/details/550?type=movie')
    await userEvent.click(await screen.findByRole('button', { name: 'Update Library' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to update library item')
  })
})
