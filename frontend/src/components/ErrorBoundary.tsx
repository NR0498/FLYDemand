import { AlertTriangle, RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

/** Catches render errors so one broken widget can never black out the whole page. */
export default class ErrorBoundary extends Component<{ children: ReactNode; compact?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("UI error:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className={this.props.compact ? "error-box" : "page container"}>
        <div className="glass card" style={{ textAlign: "center", padding: 32 }}>
          <AlertTriangle size={28} color="var(--warning)" />
          <h3 style={{ marginTop: 10 }}>This section hit a snag</h3>
          <p className="muted" style={{ margin: "8px 0 16px", fontSize: "0.9rem" }}>The rest of FLYDemand still works. Try reloading this part.</p>
          <button className="btn btn-sm" onClick={() => this.setState({ error: null })}><RefreshCw size={14} />Try again</button>
        </div>
      </div>
    );
  }
}
