import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import api from '../services/api'
import { ContentCard } from '../components/search/ContentCard'
import { Pagination } from '../components/Pagination'
import { ApiResponse, ContentType, PaginatedResponse, ContentSearchResult } from '../types'
import { usePreferences } from '../hooks/usePreferences'

const DEBOUNCE_MS = 350
const MIN_QUERY_LENGTH = 2 // enforced by the API

export default function SearchPage() {
  useEffect(() => { document.title = 'ShowFreak — Search' }, [])

  // The URL holds the search, so results survive a reload, the back button and sharing
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const type = searchParams.get('type') ?? ''
  const page = Math.max(Number(searchParams.get('page')) || 1, 1)
  const [input, setInput] = useState(query)
  const { preferences } = usePreferences()

  const updateSearch = (next: { q?: string; type?: string; page?: number }) => {
    const merged = { q: query, type, page: 1, ...next }
    const params: Record<string, string> = {}
    if (merged.q) params.q = merged.q
    if (merged.type) params.type = merged.type
    if (merged.page > 1) params.page = String(merged.page)
    setSearchParams(params, { replace: true })
  }

  useEffect(() => {
    const next = input.trim()
    if (next === query) return
    const timer = setTimeout(() => {
      setSearchParams({ ...(next && { q: next }), ...(type && { type }) }, { replace: true })
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [input, query, type, setSearchParams])

  const canSearch = query.length >= MIN_QUERY_LENGTH
  const { data, isLoading, error } = useQuery({
    queryKey: ['search', query, type, page],
    queryFn: async () => {
      const params = new URLSearchParams({ q: query, page: String(page) })
      if (type) params.set('type', type)
      const response = await api.get<ApiResponse<PaginatedResponse<ContentSearchResult>>>(`/content/search?${params}`)
      return response.data.data
    },
    enabled: canSearch,
    placeholderData: keepPreviousData,
    retry: 1,
  })

  return (
    <div className="search-page">
      <h1>Search</h1>
      <form
        role="search"
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault()
          updateSearch({ q: input.trim() })
        }}
      >
        <input
          type="search"
          aria-label="Search movies and TV shows"
          placeholder="Search movies and TV shows..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="filter-input search-input"
        />
        <div className="toggle-group">
          {[
            { value: '', label: 'All', active: 'active-all' },
            { value: ContentType.MOVIE, label: 'Movies', active: 'active-movie' },
            { value: ContentType.TV, label: 'TV Shows', active: 'active-tv' },
          ].map(({ value, label, active }) => (
            <button
              key={label}
              type="button"
              className={`toggle-btn ${type === value ? active : ''}`}
              aria-pressed={type === value}
              onClick={() => updateSearch({ q: input.trim(), type: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </form>

      {!canSearch ? (
        <p>Type at least {MIN_QUERY_LENGTH} characters to find movies and TV shows.</p>
      ) : isLoading ? (
        <p>Loading search results...</p>
      ) : error ? (
        <p role="alert">Error loading search results. Please try again.</p>
      ) : data && data.data.length > 0 ? (
        <>
          <div className="content-grid">
            {data.data.map((item) => {
              const pref = preferences.find(p => p.externalId === item.externalId && p.contentType === item.contentType)
              return (
                <ContentCard
                  key={`${item.contentType}:${item.externalId}`}
                  content={item}
                  isDisliked={!!pref}
                  preferenceId={pref?.id}
                />
              )
            })}
          </div>
          <Pagination
            label="Search result pages"
            page={page}
            totalPages={data.pagination.totalPages}
            onChange={(next) => {
              updateSearch({ page: next })
              window.scrollTo(0, 0)
            }}
          />
        </>
      ) : (
        <p>No results found for "{query}". Try a different search.</p>
      )}
    </div>
  )
}
