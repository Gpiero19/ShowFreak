import { useQuery } from '@tanstack/react-query'
import api from '../services/api'
import { ApiResponse, ContentSearchResult, ContentType } from '../types'

export function useSimilar(externalId: string, type: ContentType) {
  return useQuery({
    queryKey: ['similar', externalId, type],
    queryFn: async () => {
      const response = await api.get<ApiResponse<ContentSearchResult[]>>(`/content/${externalId}/similar?type=${type}`)
      return response.data.data ?? []
    },
    retry: 1,
    staleTime: 5 * 60 * 1000,
    enabled: !!externalId,
  })
}
