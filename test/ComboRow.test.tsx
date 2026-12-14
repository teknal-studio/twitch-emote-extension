import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { ComboRow } from '../src/popup/ComboRow';
import type { Combo, SendResult } from '../src/shared/types';

const combo = (over: Partial<Combo> = {}): Combo => ({
  id: 'c1', text: 'Kappa LETS GO Kappa', emotes: [{ name: 'Kappa', id: '25', animated: false }],
  createdAt: 1, updatedAt: 1, ...over,
});

const noop = () => {};
const okSend = () => Promise.resolve<SendResult>({ ok: true });

let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderRow = (props: Partial<Parameters<typeof ComboRow>[0]> = {}) =>
  render(<ComboRow combo={combo()} byName={null} sendDisabledReason={null}
    onSend={okSend} onEdit={noop} onDelete={noop} {...props} />);

describe('ComboRow', () => {
  it('shows the name when there is one', () => {
    renderRow({ combo: combo({ name: 'hype' }) });
    expect(screen.getByText('hype')).toBeTruthy();
    cleanup();
    const { container } = renderRow();
    expect(container.querySelector('.row-name')).toBeNull();
  });

  it('Copy writes the exact combo text and flashes "Copied to Clipboard!" over the row', async () => {
    renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('Kappa LETS GO Kappa');
    const flash = await screen.findByText('Copied to Clipboard!');
    // An overlay centred on the row, not a line of text inside its layout.
    expect(flash.classList.contains('row-flash')).toBe(true);
  });

  it('a failed copy stays in the row as an error, not as a flash', async () => {
    writeText.mockImplementation(() => Promise.reject(new Error('denied')));
    renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    const note = await screen.findByText("Couldn't copy");
    expect(note.classList.contains('row-flash')).toBe(false);
  });

  it('shows "Couldn\'t copy" when the clipboard refuses', async () => {
    writeText.mockImplementation(() => Promise.reject(new Error('denied')));
    renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText("Couldn't copy")).toBeTruthy();
  });

  it('Send is disabled with the reason as its title when sendDisabledReason is set', () => {
    const onSend = vi.fn(okSend);
    renderRow({ sendDisabledReason: 'Open a Twitch channel to send', onSend });
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.getAttribute('title')).toBe('Open a Twitch channel to send');
    fireEvent.click(send);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('Send shows "Sent" on { ok: true } and the reason text on { ok: false }', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onSend = vi.fn<() => Promise<SendResult>>()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, reason: 'Slow mode is on, wait a moment' });
    renderRow({ onSend });
    const send = screen.getByRole('button', { name: 'Send' });

    fireEvent.click(send);
    expect(await screen.findByText('Sent')).toBeTruthy();
    await act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.queryByText('Sent')).toBeNull();

    fireEvent.click(send);
    expect(await screen.findByText('Slow mode is on, wait a moment')).toBeTruthy();
    await act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByText('Slow mode is on, wait a moment')).toBeTruthy();
  });

  it('the copy flash goes away on its own after 1.5 seconds and leaves no text in the row', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { container } = renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await screen.findByText('Copied to Clipboard!');
    await act(() => { vi.advanceTimersByTime(1499); });
    expect(screen.queryByText('Copied to Clipboard!')).toBeTruthy();
    await act(() => { vi.advanceTimersByTime(1); });
    expect(screen.queryByText('Copied to Clipboard!')).toBeNull();
    expect(container.querySelector('.row-flash')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('copying again restarts the flash instead of cutting it short', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderRow();
    const copy = screen.getByRole('button', { name: 'Copy' });
    fireEvent.click(copy);
    await screen.findByText('Copied to Clipboard!');
    await act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.click(copy);
    await screen.findByText('Copied to Clipboard!');
    await act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByText('Copied to Clipboard!')).toBeTruthy();
    await act(() => { vi.advanceTimersByTime(500); });
    expect(screen.queryByText('Copied to Clipboard!')).toBeNull();
  });

  it('"Sent" is a flash too, and a refusal that follows replaces it in the row', async () => {
    const onSend = vi.fn<() => Promise<SendResult>>()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, reason: 'This chat is followers-only' });
    const { container } = renderRow({ onSend });
    const send = screen.getByRole('button', { name: 'Send' });
    fireEvent.click(send);
    expect((await screen.findByText('Sent')).classList.contains('row-flash')).toBe(true);
    fireEvent.click(send);
    const refusal = await screen.findByText('This chat is followers-only');
    expect(refusal.className).toBe('row-feedback error');
    expect(container.querySelector('.row-flash')).toBeNull();
  });

  it('has exactly one status region, whatever it is showing', async () => {
    renderRow();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await screen.findByText('Copied to Clipboard!');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('copies the text exactly as saved, never a trimmed or re-spaced version', async () => {
    renderRow({ combo: combo({ text: 'Kappa  <b>hi</b> Kappa' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('Kappa  <b>hi</b> Kappa');
  });

  it('without reorder there is no drag handle; with it, a draggable "Reorder" button', () => {
    const { container } = renderRow();
    expect(screen.queryByRole('button', { name: 'Reorder' })).toBeNull();
    expect(container.querySelector('li')!.className).toBe('row');
    cleanup();
    const reorder = {
      onDragStart: noop, onDragOver: noop, onDrop: noop, onDragEnd: noop,
      dragging: false, dropHint: null, onMoveUp: null, onMoveDown: null,
    };
    const second = renderRow({ reorder });
    const handle = screen.getByRole('button', { name: 'Reorder' });
    expect(handle.getAttribute('draggable')).toBe('true');
    expect(second.container.querySelector('li')!.className).toBe('row has-handle');
  });

  it('marks the dragged row and the landing side from the reorder props', () => {
    const base = {
      onDragStart: noop, onDragOver: noop, onDrop: noop, onDragEnd: noop, onMoveUp: null, onMoveDown: null,
    };
    const classOf = (extra: { dragging: boolean; dropHint: 'before' | 'after' | null }) => {
      const { container } = renderRow({ reorder: { ...base, ...extra } });
      const name = container.querySelector('li')!.className;
      cleanup();
      return name;
    };
    expect(classOf({ dragging: true, dropHint: null })).toBe('row has-handle dragging');
    expect(classOf({ dragging: false, dropHint: 'before' })).toBe('row has-handle drop-before');
    expect(classOf({ dragging: false, dropHint: 'after' })).toBe('row has-handle drop-after');
  });

  it('two fast clicks on Send call onSend once', async () => {
    const onSend = vi.fn(() => new Promise<SendResult>(() => {}));
    renderRow({ onSend });
    const send = screen.getByRole('button', { name: 'Send' });
    // Native clicks, not fireEvent: no act() flush between them, as with a real double click.
    send.click();
    send.click();
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('the More menu offers Edit and Delete', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    renderRow({ onEdit, onDelete });
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
