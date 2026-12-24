/** The one failure wording of the inner screens; server text such as "HTTP 502" is never shown. */
export function LoadFailure({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <p className="cal-list-state" role="alert">
      {what} 불러오지 못했습니다.
      <button type="button" onClick={onRetry}>다시 불러오기</button>
    </p>
  )
}
