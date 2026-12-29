// Stands in for api.themoviedb.org. Shapes match real responses: /discover has no media_type.
import { createServer } from 'node:http'

const movies = [
  { id: 9001, title: 'Heat Lines', release_date: '2019-05-01', vote_average: 8.4, genre_ids: [80, 18] },
  { id: 9002, title: 'Night Ledger', release_date: '2021-02-10', vote_average: 8.1, genre_ids: [28, 80] },
]
const shows = [
  { id: 9101, name: 'Harbor Street', first_air_date: '2020-09-01', vote_average: 8.9, genre_ids: [18, 80] },
  { id: 9102, name: 'Harbor Street Stories', first_air_date: '2022-01-01', vote_average: 9.5, genre_ids: [18] },
]
const listItem = item => ({ poster_path: null, overview: 'Stub overview.', ...item })
const page = results => ({ page: 1, results: results.map(listItem), total_pages: 1, total_results: results.length })

function respond(path, query) {
  const [, resource, a, b] = path.split('/')
  if (resource === 'discover') return page(a === 'tv' ? shows : movies)
  if (resource === 'trending') return page(movies.map(m => ({ ...m, media_type: 'movie' })))
  if (resource === 'search') {
    const matches = i => (i.title ?? i.name).toLowerCase().includes(query.toLowerCase())
    // The longer title comes first, to prove the API moves the exact match up
    return page((a === 'tv' ? [...shows].reverse() : movies).filter(matches))
  }
  const list = resource === 'tv' ? shows : movies
  if (b === 'recommendations') return page(list.filter(i => String(i.id) !== a))
  const item = list.find(i => String(i.id) === a)
  return item && {
    ...listItem(item),
    genres: [{ id: 18, name: 'Drama' }, { id: 80, name: 'Crime' }],
    tagline: 'Every door has a price.',
    ...(resource === 'tv' ? { episode_run_time: [52] } : { runtime: 128 }),
  }
}

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const body = url.pathname === '/health' ? { ok: true } : respond(url.pathname, url.searchParams.get('query') ?? '')
  res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body ?? { status_message: 'Not found' }))
}).listen(4010)
