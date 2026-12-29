import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ContentType, LibraryStatus } from '../types'
import api from '../services/api'
import { 
  ApiResponse, 
  ContentDetails
} from '../types'
import { useLibraryMutations } from '../hooks/useLibraryMutations'
import { usePreferenceMutations } from '../hooks/usePreferenceMutations'
import { useSimilar } from '../hooks/useSimilar'
import { ContentCard } from '../components/search/ContentCard'
import { useLibraryItem } from '../hooks/useLibraryItem'
import { usePreferences } from '../hooks/usePreferences'

const SIMILAR_COUNT = 10

const formatRuntime = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`

export default function DetailsPage() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const type = searchParams.get('type') === ContentType.TV ? ContentType.TV : ContentType.MOVIE
  
  // Fetch content details
  const { data: contentData, isLoading: isLoadingContent, error: contentError } = useQuery<ApiResponse<ContentDetails>>({
    queryKey: ['content', id, type],
    queryFn: async () => {
      const response = await api.get<ApiResponse<ContentDetails>>(`/content/${id}?type=${type}`)
      return response.data
    },
    retry: 1,
    enabled: !!id,
  })

  // Fetch user's library item for this content (if exists)
  const { data: libraryData, refetch: refetchLibrary } = useLibraryItem(id || '', type)

  const { data: similar = [] } = useSimilar(id || '', type)

  // Mutations
  const { addToLibrary, updateLibraryItem, removeFromLibrary, isAdding, isUpdating, isDeleting } = useLibraryMutations()
  const { addDislike, removeDislike, isAdding: isAddingDislike, isRemoving: isRemovingDislike } = usePreferenceMutations()

  // Fetch user's preferences to check if content is disliked
  const { preferences } = usePreferences()

  // Check if current content is disliked
  const currentDislikedPreference = preferences.find(
    (pref) => pref.externalId === id && pref.contentType === type
  )

  // Local state for form
  const [status, setStatus] = useState<LibraryStatus>(LibraryStatus.WATCHED)
  const [rating, setRating] = useState<number>(0)
  const [notes, setNotes] = useState('')
  const [actionError, setActionError] = useState('')
  const [hoveredStar, setHoveredStar] = useState(0)

  const content = contentData?.data
  const title = content?.title
  useEffect(() => {
    document.title = title ? `${title} — ShowFreak` : 'ShowFreak'
  }, [title])

  const libraryItem = libraryData?.data?.data?.[0]

   // Reset form when library item changes
   useEffect(() => {
     if (libraryItem) {
       setStatus(libraryItem.status)
       setRating(libraryItem.personalRating || 0)
       setNotes(libraryItem.notes || '')
     } else {
       setStatus(LibraryStatus.WATCHED)
       setRating(0)
       setNotes('')
     }
   }, [libraryItem])

   // Opening a similar title reuses this page, so start it from the top
   useEffect(() => {
     window.scrollTo(0, 0)
     setActionError('')
   }, [id, type])

   const handleAddToLibrary = async () => {
    if (!id || !content) return
    setActionError('')
    try {
      await addToLibrary({
        externalId: id,
        contentType: type,
        status,
      })
      await refetchLibrary()
    } catch (error) {
      console.error('Failed to add to library:', error)
      setActionError('Failed to add to library. Please try again.')
    }
  }

  const handleUpdateLibrary = async () => {
    if (!libraryItem) return
    setActionError('')
    try {
      await updateLibraryItem({
        id: libraryItem.id,
        status,
        personalRating: rating > 0 ? rating : null,
        notes: notes || null,
      })
      await refetchLibrary()
    } catch (error) {
      console.error('Failed to update library item:', error)
      setActionError('Failed to update library item. Please try again.')
    }
  }

  const handleRemoveFromLibrary = async () => {
    if (!libraryItem) return
    setActionError('')
    try {
      await removeFromLibrary(libraryItem.id)
      await refetchLibrary()
      setStatus(LibraryStatus.WATCHED)
      setRating(0)
      setNotes('')
    } catch (error) {
      console.error('Failed to remove from library:', error)
      setActionError('Failed to remove from library. Please try again.')
    }
  }

  const handleAddDislike = async () => {
    if (!id) return
    setActionError('')
    try {
      await addDislike({
        externalId: id,
        contentType: type,
      })
    } catch (error) {
      console.error('Failed to add dislike:', error)
      setActionError('Failed to add dislike. Please try again.')
    }
  }

   const handleRemoveDislike = async () => {
     if (!currentDislikedPreference) return
     setActionError('')
     try {
       await removeDislike(currentDislikedPreference.id)
     } catch (error) {
       console.error('Failed to remove dislike:', error)
       setActionError('Failed to remove dislike. Please try again.')
     }
   }

   if (isLoadingContent) {
     return <p className="details-page">Loading...</p>
   }

   if (contentError || !content) {
     return <p className="details-page" role="alert">Error loading content details</p>
   }

  return (
    <div className="details-page">
      {content.backdropPath && (
        <div
          className="details-backdrop"
          style={{ backgroundImage: `url(https://image.tmdb.org/t/p/w1280${content.backdropPath})` }}
        />
      )}
      <div className="details-content">
        {content.posterPath && (
          <img
            src={`https://image.tmdb.org/t/p/w500${content.posterPath}`}
            alt={content.title}
            className="details-poster"
          />
        )}
        <div className="details-info">
          <h1>{content.title}</h1>
          <p className="details-release">
            {[
              content.releaseYear,
              content.contentType === ContentType.TV ? 'TV show' : 'Movie',
              content.runtime && `${formatRuntime(content.runtime)}${content.contentType === ContentType.TV ? ' per episode' : ''}`,
            ].filter(Boolean).join(' • ')}
          </p>
          {content.tagline && <p className="details-tagline">{content.tagline}</p>}
          {content.voteAverage && (
            <p className="details-rating">★ {content.voteAverage.toFixed(1)}</p>
          )}
          <p className="details-overview">
            {content.overview || 'No overview available.'}
          </p>
          {content.genres && content.genres.length > 0 && (
            <p className="details-genres">
              <strong>Genres:</strong> {content.genres.join(', ')}
            </p>
          )}

          {/* Library Actions */}
          <div className="details-actions">
            <h2>My Library</h2>
            
            {libraryItem ? (
              <div className="library-item-edit">
                <div className="form-group">
                  <label htmlFor="library-status">Status:</label>
                  <select id="library-status"

                    value={status} 
                    onChange={(e) => setStatus(e.target.value as LibraryStatus)}
                    disabled={isUpdating}
                  >
                    <option value={LibraryStatus.WATCHED}>Watched</option>
                    <option value={LibraryStatus.FAVORITE}>Favorite</option>
                    <option value={LibraryStatus.WISHLIST}>Wishlist</option>
                  </select>
                </div>

                <div className="form-group">
                  <span className="form-label" id="rating-label">My Rating:</span>
                  <div className="star-rating" role="group" aria-labelledby="rating-label">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        aria-pressed={star === rating}
                        aria-label={`Rate ${star} out of 5`}
                        className={`star ${star <= (hoveredStar || rating) ? 'filled' : ''}`}
                        onClick={() => setRating(star)}
                        onMouseEnter={() => setHoveredStar(star)}
                        onMouseLeave={() => setHoveredStar(0)}
                      >
                        ★
                      </button>
                    ))}
                    <span className="rating-value">
                      {rating > 0 ? `${rating}/5` : 'Not rated'}
                    </span>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="library-notes">Notes:</label>
                  <textarea id="library-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add notes..."
                    rows={3}
                    disabled={isUpdating}
                  />
                </div>

                <div className="button-group">
                  <button 
                    onClick={handleUpdateLibrary}
                    disabled={isUpdating}
                    className="btn btn-primary"
                  >
                    {isUpdating ? 'Updating...' : 'Update Library'}
                  </button>
                  <button 
                    onClick={handleRemoveFromLibrary}
                    disabled={isDeleting}
                    className="btn btn-danger"
                  >
                    {isDeleting ? 'Removing...' : 'Remove from Library'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="library-item-add">
                <div className="form-group">
                  <label htmlFor="library-status">Add to Library:</label>
                  <select id="library-status"

                    value={status} 
                    onChange={(e) => setStatus(e.target.value as LibraryStatus)}
                    disabled={isAdding}
                  >
                    <option value={LibraryStatus.WATCHED}>Watched</option>
                    <option value={LibraryStatus.FAVORITE}>Favorite</option>
                    <option value={LibraryStatus.WISHLIST}>Wishlist</option>
                  </select>
                </div>
                <button 
                  onClick={handleAddToLibrary}
                  disabled={isAdding}
                  className="btn btn-primary"
                >
                  {isAdding ? 'Adding...' : 'Add to Library'}
                </button>
              </div>
            )}

            {actionError && <p role="alert" className="form-error">{actionError}</p>}

            {/* Dislike Section */}
            <div className="dislike-section">
              <h3>Don't recommend this?</h3>
              {currentDislikedPreference ? (
                <button 
                  onClick={handleRemoveDislike}
                  disabled={isRemovingDislike}
                  className="btn btn-secondary"
                >
                  {isRemovingDislike ? 'Removing...' : 'Remove from Dislikes'}
                </button>
              ) : (
                <button 
                  onClick={handleAddDislike}
                  disabled={isAddingDislike}
                  className="btn btn-secondary"
                >
                  {isAddingDislike ? 'Adding...' : 'Add to Dislikes'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {similar.length > 0 && (
        <section className="details-similar" aria-labelledby="similar-heading">
          <h2 id="similar-heading">Similar titles</h2>
          <div className="content-row">
            {similar.slice(0, SIMILAR_COUNT).map((item) => {
              const pref = preferences.find(p => p.externalId === item.externalId && p.contentType === item.contentType)
              return <ContentCard key={item.externalId} content={item} isDisliked={!!pref} preferenceId={pref?.id} />
            })}
          </div>
        </section>
      )}
    </div>
  )
}