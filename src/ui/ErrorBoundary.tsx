import { Component, type ErrorInfo, type ReactNode } from 'react'

export interface ErrorBoundaryProps {
  children: ReactNode
  fallback: (error: Error, reset: () => void) => ReactNode
  /** Primitives only: a shallow Object.is comparison clears the error when any entry changes. */
  resetKeys?: readonly unknown[]
  onError?: (error: Error, info: ErrorInfo) => void
}

interface ErrorBoundaryState {
  error: Error | null
}

function sameResetKeys(
  previous: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined,
) {
  if (previous === next) return true
  if (previous === undefined || next === undefined || previous.length !== next.length) return false
  return previous.every((key, index) => Object.is(key, next[index]))
}

/**
 * Catches render-time errors and rejected lazy imports below it. Errors from event handlers,
 * promises, timers and effects never reach a boundary — those keep their own per-area handling.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info)
  }

  componentDidUpdate(previous: ErrorBoundaryProps): void {
    if (this.state.error !== null && !sameResetKeys(previous.resetKeys, this.props.resetKeys))
      this.setState({ error: null })
  }

  private reset = (): void => {
    this.setState({ error: null })
  }

  render(): ReactNode {
    const { error } = this.state
    return error === null ? this.props.children : this.props.fallback(error, this.reset)
  }
}
