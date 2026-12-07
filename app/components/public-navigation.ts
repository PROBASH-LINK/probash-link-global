const topMenu = "#navigation > details";
const menuLock = '#navigation details[open], button[aria-controls="navigation"][aria-expanded="true"]';

export function closeDisclosures(header: HTMLElement | null) {
  header?.querySelectorAll<HTMLDetailsElement>("#navigation details[open]").forEach((panel) => {
    panel.open = false;
  });
}

export function startPublicNavbarMotion(header: HTMLElement) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let previousY = Math.max(0, window.scrollY);
  let direction = 0;
  let travel = 0;
  let frame = 0;
  let idle = 0;

  function reveal() {
    header.removeAttribute("data-scroll-hidden");
  }

  function rest() {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(idle);
    frame = 0;
    direction = 0;
    travel = 0;
    reveal();
  }

  function handleScroll() {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const delta = y - previousY;
      if (Math.abs(delta) < 0.5) return;

      const sign = Math.sign(delta);
      travel = direction === sign ? travel + Math.abs(delta) : Math.abs(delta);
      direction = sign;
      previousY = y;

      if (y < 60 || header.matches(":focus-within") || header.querySelector(menuLock) || (sign < 0 && travel >= 8)) {
        reveal();
      } else if (sign > 0 && travel >= 10) {
        header.setAttribute("data-scroll-hidden", "");
      }

      window.clearTimeout(idle);
      idle = window.setTimeout(rest, 175);
    });
  }

  function synchronize() {
    window.removeEventListener("scroll", handleScroll);
    rest();
    previousY = Math.max(0, window.scrollY);
    if (!reduced.matches) window.addEventListener("scroll", handleScroll, { passive: true });
  }

  const measure = () => header.style.setProperty("--market-header-height", header.offsetHeight + "px");
  const resize = new ResizeObserver(measure);
  resize.observe(header);
  measure();
  synchronize();
  reduced.addEventListener("change", synchronize);
  header.addEventListener("focusin", reveal);

  return () => {
    resize.disconnect();
    reduced.removeEventListener("change", synchronize);
    window.removeEventListener("scroll", handleScroll);
    header.removeEventListener("focusin", reveal);
    header.style.removeProperty("--market-header-height");
    rest();
  };
}

export function startPublicMenus(header: HTMLElement, closeMobile: () => void) {
  const desktop = window.matchMedia("(hover: hover) and (min-width: 851px)");
  let hovered: HTMLDetailsElement | null = null;
  let closeTimer = 0;

  function getPanel(target: EventTarget | null) {
    return target instanceof Element ? target.closest<HTMLDetailsElement>(topMenu) : null;
  }

  function enter(event: PointerEvent) {
    if (event.pointerType !== "mouse" || !desktop.matches) return;
    const panel = getPanel(event.target);
    if (!panel || (event.relatedTarget instanceof Node && panel.contains(event.relatedTarget))) return;
    const focusedPanel = getPanel(document.activeElement);
    if (focusedPanel?.open && focusedPanel !== panel) return;

    window.clearTimeout(closeTimer);
    if (panel.open) return;
    closeDisclosures(header);
    hovered = panel;
    panel.open = true;
  }

  function leave(event: PointerEvent) {
    if (event.pointerType !== "mouse" || !hovered || getPanel(event.target) !== hovered ||
      (event.relatedTarget instanceof Node && hovered.contains(event.relatedTarget))) return;
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      if (hovered && !hovered.matches(":focus-within")) hovered.open = false;
      hovered = null;
    }, 160);
  }

  function pin(event: MouseEvent) {
    if (!hovered || !(event.target instanceof Element) || event.target.closest("summary")?.parentElement !== hovered) return;
    if (hovered.open && event.detail > 0) event.preventDefault();
    window.clearTimeout(closeTimer);
    hovered = null;
  }

  function outside(event: PointerEvent) {
    if (!(event.target instanceof Node) || header.contains(event.target)) return;
    window.clearTimeout(closeTimer);
    hovered = null;
    closeDisclosures(header);
    closeMobile();
  }

  header.addEventListener("pointerover", enter);
  header.addEventListener("pointerout", leave);
  header.addEventListener("click", pin);
  document.addEventListener("pointerdown", outside);
  return () => {
    window.clearTimeout(closeTimer);
    header.removeEventListener("pointerover", enter);
    header.removeEventListener("pointerout", leave);
    header.removeEventListener("click", pin);
    document.removeEventListener("pointerdown", outside);
  };
}
