import { Component, type ReactNode } from 'react'
import { Icon } from './Icon'

/** Går noget i stykker, er det kun den del, der forsvinder, og ikke hele appen. Prøver igen, når `name` skifter. */
export class Safe extends Component<{ name: string; children: ReactNode }, { error: string }> {
  state = { error: '' }
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
  componentDidUpdate(before: { name: string }) {
    if (this.state.error && before.name !== this.props.name) this.setState({ error: '' })
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="pad" role="alert">
        <p>Der gik noget galt i {this.props.name}. Dit arbejde er her stadig.</p>
        <p className="muted">{this.state.error}</p>
        <div className="row"><button onClick={() => this.setState({ error: '' })}><Icon name="refresh" />Prøv igen</button></div>
      </div>
    )
  }
}
