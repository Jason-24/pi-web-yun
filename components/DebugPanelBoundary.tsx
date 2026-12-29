"use client";

import { Component, type ReactNode } from "react";

/** Keeps a render error in the panel from taking the page down with it. */
export class DebugPanelBoundary extends Component<{ fallback: string; backButton: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Debug panel failed:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="status"
        className="debug-panel-header"
      >
        <span className="debug-session-title">{this.props.fallback}</span>
        {this.props.backButton}
      </div>
    );
  }
}
