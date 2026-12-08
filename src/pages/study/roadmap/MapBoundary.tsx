import { Component, type ReactNode } from 'react'

/** Only around the map: if its chunk fails to load, the study list and the view toggle on the page stay usable. */
export default class MapBoundary extends Component<{ children: ReactNode; onList: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: unknown) { console.error('study roadmap failed to render', error) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="rm-fail" role="alert">
        <p><b>지도를 불러오지 못했습니다.</b> 네트워크가 끊겼거나 사이트가 새로 배포되었을 수 있어요.</p>
        <div className="rm-fail-actions">
          <button type="button" className="ui-btn ui-btn--primary" onClick={() => window.location.reload()}>새로고침</button>
          <button type="button" className="ui-btn ui-btn--secondary" onClick={this.props.onList}>목록으로 보기</button>
        </div>
      </div>
    )
  }
}
