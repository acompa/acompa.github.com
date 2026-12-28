export interface TooltipContent {
  title: string;
  lines: string[];
  note?: string;
}

/** A tooltip positioned inside `host`, which must be position: relative. Text only, via textContent. */
export function createTooltip(host: HTMLElement) {
  const el = document.createElement('div');
  el.className = 'swt-tooltip';
  el.hidden = true;
  el.setAttribute('aria-hidden', 'true');
  host.appendChild(el);

  function show(content: TooltipContent, anchorX: number, anchorY: number) {
    el.replaceChildren();
    const title = document.createElement('div');
    title.className = 'swt-tt-title';
    title.textContent = content.title;
    el.appendChild(title);
    for (const line of content.lines) {
      const row = document.createElement('div');
      row.className = 'swt-tt-line';
      row.textContent = line;
      el.appendChild(row);
    }
    if (content.note) {
      const note = document.createElement('div');
      note.className = 'swt-tt-sub';
      note.textContent = content.note;
      el.appendChild(note);
    }
    el.hidden = false;
    el.style.left = '0px';
    el.style.top = '0px';
    const hostWidth = host.clientWidth;
    const { offsetWidth: w, offsetHeight: h } = el;
    let left = anchorX + 14;
    if (left + w > hostWidth) left = anchorX - 14 - w;
    if (left < 0) left = Math.max(0, Math.min(hostWidth - w, anchorX - w / 2));
    let top = anchorY - h - 12;
    if (top < 0) top = anchorY + 16;
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function hide() {
    el.hidden = true;
  }

  return { show, hide };
}

export const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  parent?: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

export function fmt(value: number): string {
  return value.toFixed(2);
}

/**
 * Wires hover, tap and roving keyboard focus over an ordered list of marks.
 * `describe` returns tooltip content plus the anchor point in host coordinates.
 */
export function wireMarks(
  host: HTMLElement,
  svg: SVGSVGElement,
  marks: SVGElement[],
  describe: (index: number) => { content: TooltipContent; x: number; y: number },
  tooltip: ReturnType<typeof createTooltip>,
  initialIndex = 0,
) {
  let current = Math.min(initialIndex, marks.length - 1);
  let pinned: number | null = null;

  const activate = (i: number) => {
    marks.forEach((m, j) => m.classList.toggle('swt-active', j === i));
    const { content, x, y } = describe(i);
    tooltip.show(content, x, y);
  };
  const clear = () => {
    marks.forEach((m) => m.classList.remove('swt-active'));
    tooltip.hide();
  };
  const setRoving = (i: number) => {
    current = i;
    marks.forEach((m, j) => m.setAttribute('tabindex', j === i ? '0' : '-1'));
  };
  setRoving(current);

  marks.forEach((mark, i) => {
    mark.addEventListener('pointerenter', (e) => {
      if ((e as PointerEvent).pointerType === 'mouse' && pinned === null) activate(i);
    });
    mark.addEventListener('pointerleave', (e) => {
      if ((e as PointerEvent).pointerType === 'mouse' && pinned === null) clear();
    });
    mark.addEventListener('click', (e) => {
      e.stopPropagation();
      if (pinned === i) {
        pinned = null;
        clear();
        return;
      }
      pinned = i;
      setRoving(i);
      mark.focus({ preventScroll: true });
      activate(i);
    });
    mark.addEventListener('focus', () => {
      setRoving(i);
      activate(i);
    });
    mark.addEventListener('blur', () => {
      if (pinned === i) pinned = null;
      clear();
    });
  });

  svg.addEventListener('keydown', (e) => {
    const forward = ['ArrowRight', 'ArrowDown'];
    const back = ['ArrowLeft', 'ArrowUp'];
    let next: number | null = null;
    if (forward.includes(e.key)) next = Math.min(marks.length - 1, current + 1);
    else if (back.includes(e.key)) next = Math.max(0, current - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = marks.length - 1;
    else if (e.key === 'Escape') {
      pinned = null;
      clear();
      return;
    }
    if (next === null) return;
    e.preventDefault();
    pinned = null;
    setRoving(next);
    marks[next].focus({ preventScroll: true });
  });

  const onDocClick = () => {
    if (pinned !== null) {
      pinned = null;
      clear();
    }
  };
  document.addEventListener('click', onDocClick);

  return {
    current: () => current,
    dispose: () => document.removeEventListener('click', onDocClick),
  };
}
