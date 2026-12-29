import axios, { AxiosInstance } from 'axios'

interface TMDBConfig {
  apiKey: string
  baseURL: string
  imageBaseURL: string
}

export type ContentType = 'movie' | 'tv'

export interface TMDBListItem {
  id: number
  title?: string
  name?: string
  release_date?: string
  first_air_date?: string
  poster_path: string | null
  vote_average: number
  vote_count?: number
  genre_ids?: number[]
  overview?: string
  media_type?: string // only present on /trending and /search/multi
}

export interface TMDBPage {
  results?: TMDBListItem[]
  total_pages?: number
  total_results?: number
}

export interface TMDBDetails extends Omit<TMDBListItem, 'genre_ids'> {
  genres?: { id: number; name: string }[]
  tagline?: string
  runtime?: number
  episode_run_time?: number[]
  status?: string
  vote_count?: number
  popularity?: number
  backdrop_path?: string | null
  original_language?: string
}

export const tmdbTitle = (item: Pick<TMDBListItem, 'title' | 'name'>) => item.title ?? item.name ?? 'Untitled'

export const tmdbYear = (item: Pick<TMDBListItem, 'release_date' | 'first_air_date'>) =>
  parseInt(item.release_date || item.first_air_date || '', 10) || null

export class TMDBService {
  public client: AxiosInstance
  private imageBaseURL: string

  constructor(config: TMDBConfig) {
    this.imageBaseURL = config.imageBaseURL
    this.client = axios.create({
      baseURL: config.baseURL,
      params: {
        api_key: config.apiKey,
        language: 'en-US',
      },
    })
  }

  getImageUrl(path: string | null, size: string = 'w500'): string {
    if (!path) return ''
    return `${this.imageBaseURL}/${size}${path}`
  }

  async searchMovies(query: string, page: number = 1): Promise<TMDBPage> {
    const response = await this.client.get('/search/movie', {
      params: { query, page },
    })
    return response.data
  }

  async searchTVShows(query: string, page: number = 1): Promise<TMDBPage> {
    const response = await this.client.get('/search/tv', {
      params: { query, page },
    })
    return response.data
  }

  async getMovieDetails(id: string): Promise<TMDBDetails> {
    const response = await this.client.get(`/movie/${id}`)
    return response.data
  }

  async getTVShowDetails(id: string): Promise<TMDBDetails> {
    const response = await this.client.get(`/tv/${id}`)
    return response.data
  }

  // TMDB's /similar matches loosely on keywords; /recommendations is based on what people watch together
  async getSimilarMovies(id: string, page: number = 1): Promise<TMDBPage> {
    const response = await this.client.get(`/movie/${id}/recommendations`, {
      params: { page },
    })
    return response.data
  }

  async getSimilarTVShows(id: string, page: number = 1): Promise<TMDBPage> {
    const response = await this.client.get(`/tv/${id}/recommendations`, {
      params: { page },
    })
    return response.data
  }

  async getTrending(mediaType: 'movie' | 'tv' | 'all' = 'all', timeWindow: 'day' | 'week' = 'week', page: number = 1): Promise<TMDBPage> {
    const response = await this.client.get(`/trending/${mediaType}/${timeWindow}`, { params: { page } })
    return response.data
  }
}

export function createTMDBService(apiKey: string, baseURL = 'https://api.themoviedb.org/3', imageBaseURL = 'https://image.tmdb.org/t/p') {
  return new TMDBService({ apiKey, baseURL, imageBaseURL })
}