import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountAtlasStyle } from '../../src/ui/atlasStyle';

type Handler = (event: { code?: string; stopPropagation?(): void }) => void;
interface FakeNode {
  children: FakeNode[];
  handlers: Map<string, Handler>;
  attributes: Map<string, string>;
  setAttribute(key: string, value: string): void;
  addEventListener(key: string, cb: Handler): void;
  append(...children: FakeNode[]): void;
}
function makeNode(): FakeNode {
  const handlers = new Map<string, Handler>();
  const attributes = new Map<string, string>();
  return {
    children: [],
    handlers, attributes,
    setAttribute: (key: string, value: string) => attributes.set(key, value),
    addEventListener: (key: string, cb: Handler) => handlers.set(key, cb),
    append(...children: FakeNode[]) { this.children.push(...children); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('atlas material preference', () => {
  function prepare(read: () => string | null, write: (key: string, value: string) => void) {
    const doc = { documentElement: { dataset: { atlasStyle: '' } }, createElement: makeNode };
    vi.stubGlobal('document', doc);
    vi.stubGlobal('localStorage', { getItem: read, setItem: write });
    const mount = makeNode();
    const apply = vi.fn<(on: boolean) => void>();
    mountAtlasStyle(mount as unknown as HTMLElement, apply);
    return { doc, button: mount.children[0]!, apply };
  }

  it('uses the existing map initially and applies the same visual and accessible state on click', () => {
    const write = vi.fn();
    const { button, apply, doc } = prepare(() => null, write);
    expect(apply).toHaveBeenLastCalledWith(false);
    expect(button.attributes.get('aria-pressed')).toBe('false');
    button.handlers.get('click')!({});
    expect(apply).toHaveBeenLastCalledWith(true);
    expect(doc.documentElement.dataset.atlasStyle).toBe('ink');
    expect(button.attributes.get('aria-pressed')).toBe('true');
    expect(write).toHaveBeenCalledWith('settlement:atlas-ink:v1', '1');
  });
  it('restores a preference without a campaign save', () => {
    const { apply, button } = prepare(() => '1', vi.fn());
    expect(apply).toHaveBeenLastCalledWith(true);
    expect(button.attributes.get('aria-pressed')).toBe('true');
  });
  it('works in restricted storage without claiming keyboard events from game hotkeys', () => {
    const denied = () => { throw Error('Storage disabled'); };
    const { button, apply } = prepare(denied, denied);
    expect(button.handlers.has('keydown')).toBe(false);
    expect(button.handlers.has('keyup')).toBe(false);
    button.handlers.get('click')!({});
    expect(apply).toHaveBeenLastCalledWith(true);
  });
});
