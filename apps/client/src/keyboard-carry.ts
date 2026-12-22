import { changesAnything, levelSlot, moveSlots, sidebarPlan, stepSlot, type ListOrder, type MoveGroup, type MovePlan, type MoveSlot } from "./keyboard-move";
import { dayKey } from "./schedule";
import type { TaskDto } from "./tasks";

// Move by keyboard on screen: the picked-up row floats over the list, the rows between make room
// for it, and a line shows where (and how deep) it will land. React keeps owning the rows: this
// sets only the `translate` property, `--lift` and data attributes, and takes them off again.

const LIFT = 6; // px the card floats right and down of its place, so the drop line shows above it
const ROW = ".task-row[data-task-id]";
const SIDEBAR = '.sidebar a[href]:not([data-pending-project])';

/** One thing in a list's vertical flow: a row (or its drag wrapper), a heading, Add task. */
interface Item { element: HTMLElement; row: HTMLElement | null; group: number }
interface Page { items: Item[]; groups: MoveGroup[]; list: HTMLElement; order: ListOrder }

function readPage(list: HTMLElement): Page {
  const sections = [...list.querySelectorAll<HTMLElement>("section:not(.task-insert)")];
  const items: Item[] = [];
  const groups = sections.map((section, group): MoveGroup => {
    const rows: MoveGroup["rows"] = [];
    for (const element of section.children) {
      // Hidden (collapsed) rows and out-of-flow helpers have no box in the list.
      if (!(element instanceof HTMLElement) || !element.offsetParent) continue;
      const row = element.matches(ROW) ? element : element.querySelector<HTMLElement>(`:scope > ${ROW}`);
      items.push({ element, row, group });
      if (row) rows.push({ id: row.dataset.taskId!, depth: Number(row.dataset.depth ?? 0) });
    }
    return { target: section.dataset.moveTarget ?? null, rows };
  });
  const order = (list.dataset.order ?? list.closest<HTMLElement>("main")?.dataset.order ?? "smart") as ListOrder;
  return { items, groups, list, order };
}

/** Top edge in the list; unlike a bounding box it ignores the translations in progress. */
function topOf(element: HTMLElement, list: HTMLElement) {
  let top = 0;
  for (let node: HTMLElement | null = element; node && node !== list && list.contains(node); node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
}

export interface CarryHost {
  tasks(): TaskDto[];
  /** Read out by screen readers. */
  say(message: string): void;
  move(plan: MovePlan): void;
  /** Opens the sidebar when it is closed. */
  showSidebar(): void;
  onEnd(): void;
  /** The list shows the move (or gave up waiting): focus can go back to the row. */
  onSettled(): void;
}

/** One task being moved by keyboard, from pick-up to drop or cancel. */
export class Carry {
  private slot!: MoveSlot;
  private wanted = 0;
  private aside: HTMLElement | null = null;
  private ended = false;
  private touched = new Set<HTMLElement>();
  private constructor(private id: string, private title: string, private list: HTMLElement, private host: CarryHost) {}

  /** Picks up the focused row, or null when it isn't an open task in a list. */
  static pickUp(row: HTMLElement | null, host: CarryHost): Carry | null {
    const list = row?.matches(ROW) ? row.closest<HTMLElement>('[data-region="task-list"]') : null;
    const task = list && host.tasks().find(item => item.id === row!.dataset.taskId);
    if (!list || !task || task.status === "done") return null;
    const carry = new Carry(task.id, task.title, list, host);
    const origin = carry.slots().find(slot => slot.origin);
    if (!origin) return null;
    carry.slot = origin;
    carry.wanted = origin.depth;
    carry.draw();
    host.say(`Picked up ${task.title}. Arrow keys move it, right makes it a sub-task, Space drops it, Escape puts it back.`);
    return carry;
  }

  private slots() { const page = readPage(this.list); return moveSlots(this.id, page.groups, this.host.tasks(), page.order); }

  /** The list can change underneath (another device): places are read again on every key. */
  private current(): { slots: MoveSlot[]; slot: MoveSlot } | null {
    const slots = this.slots();
    const slot = slots.find(item => item.group === this.slot.group && item.index === this.slot.index && item.depth === this.slot.depth) ?? slots.find(item => item.origin);
    if (!slot) { this.cancel(); return null; }
    return { slots, slot };
  }

  step(step: 1 | -1) {
    if (this.aside) return this.stepSidebar(step);
    const now = this.current();
    if (now) this.go(stepSlot(now.slots, now.slot, step, this.wanted), now.slot);
  }
  level(step: 1 | -1) {
    if (this.aside) return;
    const now = this.current();
    if (!now) return;
    const next = levelSlot(now.slots, now.slot, step);
    if (next) this.wanted = next.depth;
    this.go(next, now.slot);
  }
  private go(next: MoveSlot | undefined, from: MoveSlot) {
    this.slot = next ?? from;
    this.draw();
    if (!next) return this.host.say("It can't go further.");
    const rows = readPage(this.list).groups[next.group]!.rows.filter(row => row.id !== this.id);
    const name = (id?: string | null) => this.host.tasks().find(task => task.id === id)?.title;
    const above = name(rows[next.index - 1]?.id);
    this.host.say(next.origin ? "Back where it was." : next.depth > 0 ? `Sub-task of ${name(next.parentId)}.` : above ? `Below ${above}.` : "At the top.");
  }

  /** F6: to the sidebar's projects, Inbox and Today, and back to the list. */
  toggleSidebar() {
    if (this.aside) { this.aim(null); this.draw(); return this.host.say("Back in the list."); }
    if (!this.links().length) this.host.showSidebar();
    // A closed sidebar slides in first.
    const until = Date.now() + 600;
    const open = () => {
      if (this.ended) return;
      const links = this.links();
      if (!links.length && Date.now() < until) return void requestAnimationFrame(open);
      // The page it is on is the natural start.
      const first = links.find(link => link.getAttribute("aria-current") === "page") ?? links[0];
      if (!first || !this.list.isConnected) return this.host.say("There is nowhere to drop it in the sidebar.");
      this.aim(first);
      this.draw();
    };
    open();
  }
  private links() {
    const task = this.task();
    const sidebar = document.querySelector<HTMLElement>(".sidebar");
    if (!task || !sidebar || sidebar.getBoundingClientRect().right <= 0) return [];
    return [...document.querySelectorAll<HTMLAnchorElement>(SIDEBAR)].filter(link => link.getClientRects().length && sidebarPlan(task, link.pathname, dayKey(new Date())));
  }
  private stepSidebar(step: 1 | -1) {
    const links = this.links(), at = links.indexOf(this.aside as HTMLAnchorElement);
    this.aim(links[Math.max(0, Math.min(links.length - 1, at + step))] ?? null);
  }
  private aim(link: HTMLElement | null) {
    this.aside?.removeAttribute("data-move-over");
    this.aside = link;
    link?.setAttribute("data-move-over", "");
    link?.scrollIntoView({ block: "nearest" });
    if (link) this.host.say(`${(link.textContent ?? "").replace(link.querySelector(".nav-badge")?.textContent ?? "", "").trim()}.`);
  }

  private task() { return this.host.tasks().find(task => task.id === this.id); }

  drop() {
    const task = this.task();
    const plan = this.aside && task ? sidebarPlan(task, (this.aside as HTMLAnchorElement).pathname, dayKey(new Date())) : this.current()?.slot.plan;
    if (!plan) return;
    this.aim(null);
    if (!changesAnything(plan)) { this.host.say(`Dropped ${this.title}.`); return this.end(); }
    // The card stays put until the list shows the move, so it never flashes back to its old place.
    const settle = () => { observer.disconnect(); clearTimeout(late); this.clear(); this.host.onSettled(); };
    const observer = new MutationObserver(settle), late = setTimeout(settle, 400);
    observer.observe(this.list, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-depth", "data-parent-id"] });
    this.ended = true;
    this.host.onEnd();
    this.host.move(plan);
    this.host.say(`Dropped ${this.title}.`);
  }
  cancel() { this.aim(null); this.host.say(`Put ${this.title} back.`); this.end(); }
  private end() { this.ended = true; this.clear(); this.host.onEnd(); }

  private clear() {
    delete this.list.dataset.moving;
    for (const element of this.touched) { element.style.removeProperty("translate"); element.style.removeProperty("--lift"); delete element.dataset.lifted; }
    this.touched.clear();
  }

  private draw() {
    const { items, list } = readPage(this.list);
    const first = items.findIndex(item => item.row?.dataset.taskId === this.id);
    if (first < 0) return;
    const depth = (item: Item) => Number(item.row?.dataset.depth ?? 0);
    const own = depth(items[first]!);
    let last = first;
    for (let i = first + 1; i < items.length && items[i]!.group === items[first]!.group; i++) if (items[i]!.row) { if (depth(items[i]!) <= own) break; last = i; }
    const block = items.slice(first, last + 1), rest = items.filter(item => !block.includes(item));

    // The item it lands before: the group's index-th row, or what follows the group's last row (Add task).
    const { group, index } = this.slot;
    const rows = rest.filter(item => item.group === group && item.row);
    let before = rows[index] ? rest.indexOf(rows[index]!) : -1;
    if (before < 0) {
      const previous = rows[index - 1];
      const tail = rest.findIndex(item => item.group === group && item.element.matches(".composer, .composer-form"));
      const next = rest.findIndex(item => item.group > group);
      before = previous ? rest.indexOf(previous) + 1 : tail >= 0 ? tail : next >= 0 ? next : rest.length;
    }
    const top = topOf(block[0]!.element, list), end = topOf(items[last]!.element, list) + items[last]!.element.offsetHeight;
    const height = end - top;
    const down = before > first;
    // `rest` skips the block, so indexes below `first` are the rows above it.
    const landing = down ? (() => { const above = rest[before - 1]!.element; return topOf(above, list) + above.offsetHeight - height; })()
      : before === first ? top : topOf(rest[before]!.element, list);

    this.clear();
    list.dataset.moving = "";
    rest.forEach((item, at) => {
      const shift = down && at >= first && at < before ? -height : !down && at >= before && at < first ? height : 0;
      if (shift) this.put(item.element, `0 ${shift}px`);
    });
    block.forEach((item, at) => {
      const lifted = item.row ?? item.element;
      this.put(lifted, `${LIFT}px ${landing - top + LIFT}px`);
      lifted.dataset.lifted = this.aside ? "aside" : at ? "child" : "root";
      lifted.style.setProperty("--lift", String(this.slot.depth + depth(item) - own));
    });
    const root = block[0]!.row!;
    if (!this.aside) { root.scrollIntoView({ block: "nearest" }); setTimeout(() => root.dataset.lifted && root.scrollIntoView({ block: "nearest" }), 180); }
  }
  private put(element: HTMLElement, translate: string) { element.style.setProperty("translate", translate); this.touched.add(element); }
}
