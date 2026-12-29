import { useNavigate } from 'react-router-dom'
import { ContentSearchResult, LibraryItem, Recommendation } from '../../types'
import { usePreferenceMutations } from '../../hooks/usePreferenceMutations'

interface ContentCardProps {
  content: ContentSearchResult | LibraryItem | Recommendation
  isDisliked?: boolean
  preferenceId?: string
}

export function ContentCard({ content, isDisliked = false, preferenceId }: ContentCardProps) {
  const navigate = useNavigate()
  const { addDislike, removeDislike, isAdding, isRemoving } = usePreferenceMutations()

  const contentExternalId = String(content.externalId)
  const contentType = content.contentType

  const handleDislikeClick = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (isAdding || isRemoving) return
    try {
      if (isDisliked && preferenceId) {
        await removeDislike(preferenceId)
      } else {
        await addDislike({ externalId: contentExternalId, contentType })
      }
    } catch (error) {
      console.error('Dislike action failed:', error)
    }
  }

  const handleCardClick = () => {
    navigate(`/details/${contentExternalId}?type=${contentType}`)
  }

  return (
    <div
      className="content-card"
      onClick={handleCardClick}
    >
      <div style={{ position: 'relative' }}>
        {content.posterPath ? (
          <img
            src={`https://image.tmdb.org/t/p/w500${content.posterPath}`}
            alt={content.title}
          />
        ) : (
          <div className="poster-placeholder">No image</div>
        )}
        {content.voteAverage && (
          <div style={{
            position: 'absolute',
            top: '0.5rem',
            right: '0.5rem',
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            color: '#fbbf24',
            padding: '0.25rem 0.5rem',
            borderRadius: '0.25rem',
            fontSize: '0.8125rem',
            fontWeight: 'bold',
          }}>
            ★ {content.voteAverage.toFixed(1)}
          </div>
        )}
        <button
          type="button"
          onClick={handleDislikeClick}
          disabled={isAdding || isRemoving}
          style={{
            position: 'absolute',
            bottom: '0.5rem',
            right: '0.5rem',
            backgroundColor: isDisliked ? 'rgba(239, 68, 68, 0.9)' : 'rgba(0, 0, 0, 0.75)',
            color: 'white',
            border: 'none',
            borderRadius: '50%',
            width: '28px',
            height: '28px',
            cursor: 'pointer',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2,
          }}
          aria-label={isDisliked ? `Remove ${content.title} from dislikes` : `Dislike ${content.title}`}
          title={isDisliked ? 'Remove from dislikes' : 'Add to dislikes'}
        >
          ×
        </button>
      </div>
      <h3 style={{ marginBottom: '0.125rem' }}>{content.title}</h3>
      <p style={{ margin: '0 0 0.125rem 0', color: '#9ca3af' }}>{content.releaseYear}</p>
      {'personalRating' in content && content.personalRating !== null && (
        <span style={{ color: '#3b82f6', fontWeight: 'bold', fontSize: '0.8125rem' }}>
          Your rating: {content.personalRating} ★
        </span>
      )}
    </div>
  )
}
