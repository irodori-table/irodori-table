import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TerminalView } from "@/features/terminal/TerminalView";

const xterm = vi.hoisted(() => ({
  send: (_data: string) => {},
}));
const pty = vi.hoisted(() => ({
  spawn: vi.fn(),
  write: vi.fn(() => Promise.resolve()),
  kill: vi.fn(() => Promise.resolve()),
  resize: vi.fn(() => Promise.resolve()),
}));

// xterm.js needs a real canvas. The view only needs something that reports
// input, including the replies xterm sends on its own.
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    options = {};
    loadAddon() {}
    open() {}
    write() {}
    focus() {}
    dispose() {}
    onData(listener: (data: string) => void) {
      xterm.send = listener;
      return { dispose() {} };
    }
  },
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit() {}
  },
}));
vi.mock("@xterm/addon-webgl", () => ({ WebglAddon: class {} }));
vi.mock("@/lib/tauri/pty", () => ({
  ptySpawn: pty.spawn,
  ptyWrite: pty.write,
  ptyKill: pty.kill,
  ptyResize: pty.resize,
}));

let resolveSpawn: (id: string) => void;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  pty.spawn.mockImplementation(
    () => new Promise<string>((resolve) => (resolveSpawn = resolve)),
  );
});

describe("TerminalView before the session has an id", () => {
  // Windows' ConPTY asks for the cursor position as it starts and prints
  // nothing until it gets the reply, which arrives before spawn returns.
  it("delivers early input once the session exists", async () => {
    render(<TerminalView active />);

    xterm.send("\x1b[1;1R");
    xterm.send("ls");
    expect(pty.write).not.toHaveBeenCalled();

    resolveSpawn("pty-1");
    await vi.waitFor(() =>
      expect(pty.write).toHaveBeenCalledWith("pty-1", "\x1b[1;1Rls"),
    );
  });

  it("ends a shell that starts after the tab was closed", async () => {
    const view = render(<TerminalView active />);
    view.unmount();

    resolveSpawn("pty-2");
    await vi.waitFor(() => expect(pty.kill).toHaveBeenCalledWith("pty-2"));
    expect(pty.write).not.toHaveBeenCalled();
  });
});
