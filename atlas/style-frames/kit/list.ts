/** The places and routes as two plain lists of buttons, behind the map, for the keyboard and for screen readers. */
export function placeList(on: { focus(id: string): void; blur(): void; pick(id: string): void }) {
  const element = Object.assign(document.createElement('div'), { className: 'map-list' });
  const lists = Object.fromEntries((['Places', 'Routes'] as const).map((name) => {
    const list = document.createElement('ul');
    list.setAttribute('aria-label', name);
    element.append(list);
    return [name, list];
  })) as Record<'Places' | 'Routes', HTMLUListElement>;
  const buttons = new Map<string, HTMLButtonElement>();
  return {
    element,
    set(list: 'Places' | 'Routes', { id, name, detail }: { id: string; name: string; detail?: string }) {
      let button = buttons.get(id);
      if (!button) {
        button = Object.assign(document.createElement('button'), { type: 'button' });
        button.dataset.id = id;
        button.addEventListener('focus', () => on.focus(id));
        button.addEventListener('blur', () => on.blur());
        button.addEventListener('click', () => on.pick(id));
        buttons.set(id, button);
        const item = document.createElement('li');
        item.append(button);
        lists[list].append(item);
      }
      button.replaceChildren(name, ...(detail ? [Object.assign(document.createElement('span'), { textContent: ` ${detail}` })] : []));
    },
    drop(id: string) { buttons.get(id)?.parentElement?.remove(); buttons.delete(id); },
    press(chosen: string | null) { for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === chosen)); },
  };
}
