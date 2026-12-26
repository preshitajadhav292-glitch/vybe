"use client";
import { Component, type ReactNode } from "react";
import { Button } from "./ui";

/** Keeps a crash inside one part of the screen, so the rest of the page and the music carry on. */
export class Contained extends Component<{ name: string; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div role="alert" className="pointer-events-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-coal p-4 text-sm">
        <span>{this.props.name} stopped working. Everything else is fine.</span>
        <Button size="sm" variant="soft" onClick={() => this.setState({ broken: false })}>Try again</Button>
      </div>
    );
  }
}
