/**
 * Names the components React rendered, the way React DevTools finds them.
 * Import this before `react-test-renderer`, which looks for the hook as it loads.
 */
type Fiber = {
  tag: number;
  flags: number;
  type: { name?: string; displayName?: string; render?: { name?: string }; type?: { name?: string } } | null;
  alternate: Fiber | null;
  child: Fiber | null;
  sibling: Fiber | null;
};

/** Function, class, forwardRef, and the two memo kinds. */
const COMPONENT_TAGS = [0, 1, 11, 14, 15];
const PERFORMED_WORK = 1;
let rendered: string[] = [];

function visit(fiber: Fiber, previous: Fiber | null) {
  if (fiber === previous) return;
  if (COMPONENT_TAGS.includes(fiber.tag) && (!previous || fiber.flags & PERFORMED_WORK)) {
    const { type } = fiber;
    rendered.push(type?.displayName ?? type?.name ?? type?.render?.name ?? type?.type?.name ?? "Unknown");
  }
  if (previous && fiber.child === previous.child) return;
  for (let child = fiber.child; child; child = child.sibling) visit(child, child.alternate);
}

Object.assign(globalThis, {
  __REACT_DEVTOOLS_GLOBAL_HOOK__: {
    isDisabled: false,
    supportsFiber: true,
    inject: () => 1,
    checkDCE() {},
    onScheduleFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_id: number, root: { current: Fiber }) {
      visit(root.current, root.current.alternate);
    },
  },
});

/** Runs an update and returns the sorted names of every component it rendered. */
export async function componentsRenderedBy(update: () => Promise<void>): Promise<string[]> {
  rendered = [];
  await update();
  return rendered.sort();
}
