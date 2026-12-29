import { Link } from 'react-router-dom'
import { ContentSearchResult, ContentType, LibraryItem, Recommendation } from '../../types'
import { usePreferenceMutations } from '../../hooks/usePreferenceMutations'

type CardContent = Pick<
  ContentSearchResult,
  'externalId' | 'contentType' | 'title' | 'posterPath' | 'voteAverage' | 'releaseYear'
> &
  Partial<Pick<LibraryItem, 'personalRating'> & Pick<Recommendation, 'becauseOf'>>

interface ContentCardProps {
  content: CardContent
  isDisliked?: boolean
  preferenceId?: string
}

export function ContentCard({ content, isDisliked = false, preferenceId }: ContentCardProps) {
  const { addDislike, removeDislike, isAdding, isRemoving } = usePreferenceMutations()
  const { externalId, contentType, title, posterPath, voteAverage, releaseYear, personalRating, becauseOf } = content

  const handleDislikeClick = async () => {
    try {
      if (isDisliked && preferenceId) {
        await removeDislike(preferenceId)
      } else {
        await addDislike({ externalId, contentType })
      }
    } catch (error) {
      console.error('Dislike action failed:', error)
    }
  }

  return (
    <article className="content-card">
      <div className="content-card-poster">
        {posterPath ? (
          <img src={`https://image.tmdb.org/t/p/w342${posterPath}`} alt="" loading="lazy" />
        ) : (
          <div className="poster-placeholder">No image</div>
        )}
        {!!voteAverage && <span className="content-card-score">★ {voteAverage.toFixed(1)}</span>}
        <button
          type="button"
          className={`content-card-dislike ${isDisliked ? 'is-disliked' : ''}`}
          onClick={handleDislikeClick}
          disabled={isAdding || isRemoving}
          aria-label={isDisliked ? `Remove ${title} from dislikes` : `Dislike ${title}`}
          title={isDisliked ? 'Remove from dislikes' : 'Add to dislikes'}
        >
          ×
        </button>
      </div>
      <h3>
        {/* The link's ::after covers the card, so the whole card is clickable but only one control is announced */}
        <Link to={`/details/${externalId}?type=${contentType}`} className="content-card-link">{title}</Link>
      </h3>
      <p className="content-card-meta">
        {releaseYear && <>{releaseYear} · </>}
        {contentType === ContentType.TV ? 'TV' : 'Movie'}
      </p>
      {becauseOf && (
        <p className="content-card-reason">
          Because you {becauseOf.personalRating ? 'rated' : 'watched'} <strong>{becauseOf.title}</strong>
          {becauseOf.personalRating && ` ${becauseOf.personalRating}★`}
        </p>
      )}
      {personalRating && <p className="content-card-rating">Your rating: {personalRating} ★</p>}
    </article>
  )
}
