import { useQuery } from '@tanstack/react-query'
import api from '../services/api'
import { ApiResponse, ContentType, LibraryItem, PaginatedResponse } from '../types'

export function useLibraryItem(externalId: string, type: ContentType) {
  return useQuery<ApiResponse<PaginatedResponse<LibraryItem>>>({
    queryKey: ['libraryItem', externalId, type],
    queryFn: async () => {
      const response = await api.get<ApiResponse<PaginatedResponse<LibraryItem>>>(
        `/library?externalId=${externalId}&type=${type}&limit=1`,
      )
      return response.data
    },
    retry: 1,
    staleTime: 5 * 60 * 1000,
    enabled: !!externalId,
  })
}