import type { MenuCommand } from '../shared/editor-contract';
import { commandForKey, NATIVE_EDIT, shouldDropMenuCommand, type AppCommand } from '../shared/accelerators';
import { DESKTOP_COMMANDS, type DesktopCommand } from '../shared/ipc';
import type { DesktopApi } from '../shared/desktop-api';

export function isEditable(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const textual = ['text', 'search', 'url', 'tel', 'email', 'password', 'number', ''];
    return textual.includes(el.type) && !el.readOnly && !el.disabled;
  }
  return (el as HTMLElement).isContentEditable === true;
}

/**
 * Routes native menu commands. Desktop-only commands go to the shell; edit commands inside text
 * fields become native editing; everything else goes to the mounted editor (or the shell when the
 * start screen is showing). A menu command duplicating a key press the page already handled is dropped.
 */
export class CommandRouter {
  private editorListeners = new Set<(cmd: MenuCommand) => void>();
  private shellHandler: ((cmd: AppCommand, editorMounted: boolean) => boolean) | null = null;
  private lastKey: { command: AppCommand; at: number; event: KeyboardEvent; editable: boolean } | null = null;
  private mac: boolean;

  constructor(private desktop: DesktopApi) {
    this.mac = desktop.platform === 'mac';
    window.addEventListener(
      'keydown',
      (e) => {
        const command = commandForKey(e, this.mac);
        this.lastKey = command ? { command, at: performance.now(), event: e, editable: isEditable(document.activeElement) } : null;
      },
      true,
    );
    desktop.onMenuCommand((cmd) => this.dispatch(cmd));
  }

  /** Shell handler: return true when handled. */
  setShellHandler(fn: (cmd: AppCommand, editorMounted: boolean) => boolean): () => void {
    this.shellHandler = fn;
    return () => {
      if (this.shellHandler === fn) this.shellHandler = null;
    };
  }

  /** Used by the PlatformBridge's onMenuCommand. */
  subscribeEditor(cb: (cmd: MenuCommand) => void): () => void {
    this.editorListeners.add(cb);
    return () => this.editorListeners.delete(cb);
  }

  dispatch(cmd: AppCommand): void {
    const k = this.lastKey;
    const recent = k ? { command: k.command, at: k.at, defaultPrevented: k.event.defaultPrevented, editableTarget: k.editable } : null;
    if (shouldDropMenuCommand(cmd, recent, performance.now(), this.mac)) return;
    const native = NATIVE_EDIT[cmd];
    if (native && isEditable(document.activeElement)) {
      this.desktop.nativeEdit(native);
      return;
    }
    const editorMounted = this.editorListeners.size > 0;
    if (this.shellHandler?.(cmd, editorMounted)) return;
    if ((DESKTOP_COMMANDS as readonly string[]).includes(cmd)) return;
    for (const l of [...this.editorListeners]) l(cmd as Exclude<AppCommand, DesktopCommand>);
  }
}

let singleton: CommandRouter | null = null;
/** One router per page: it listens to keys and menu IPC for the page's whole life. */
export function getCommandRouter(desktop: DesktopApi): CommandRouter {
  singleton ??= new CommandRouter(desktop);
  return singleton;
}
