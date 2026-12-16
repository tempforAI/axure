import { mergeDeep } from './defaults';
import type { AdaptiveView, Id, Project, Style, Widget, WidgetStyleDef, InteractionStyleKind } from './model';

/** Chain of view ids from the base view to the given view (base excluded). */
export function viewChain(views: AdaptiveView[], viewId: Id | null | undefined): Id[] {
  const chain: Id[] = [];
  const guard = new Set<Id>();
  let cur = viewId ? views.find((v) => v.id === viewId) : undefined;
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    chain.unshift(cur.id);
    cur = cur.inheritsFrom ? views.find((v) => v.id === cur!.inheritsFrom) : undefined;
  }
  return chain;
}

/** Widget as it appears in an adaptive view (overrides applied along the inheritance chain). */
export function resolveWidgetForView(widget: Widget, views: AdaptiveView[], viewId: Id | null | undefined): Widget {
  if (!viewId || !widget.viewOverrides) return widget;
  let w = widget;
  for (const id of viewChain(views, viewId)) {
    const o = widget.viewOverrides[id];
    if (!o) continue;
    w = {
      ...w,
      x: o.x ?? w.x,
      y: o.y ?? w.y,
      width: o.width ?? w.width,
      height: o.height ?? w.height,
      hidden: o.hidden ?? w.hidden,
      text: o.text ?? w.text,
      rotation: o.rotation ?? w.rotation,
      style: o.style ? mergeDeep(w.style, o.style) : w.style,
      props: o.props ? { ...w.props, ...o.props } : w.props,
    };
  }
  return w;
}

/** Pick the adaptive view that matches a viewport width. Returns null for the base view. */
export function matchAdaptiveView(views: AdaptiveView[], width: number): AdaptiveView | null {
  const le = views.filter((v) => v.condition === 'width<=' && width <= v.width).sort((a, b) => a.width - b.width);
  if (le.length) return le[0]!;
  const ge = views.filter((v) => v.condition === 'width>=' && width >= v.width).sort((a, b) => b.width - a.width);
  return ge[0] ?? null;
}

/** Final style for a widget: style library reference, widget style, then runtime interaction states. */
export function resolveStyle(widget: Widget, styles: WidgetStyleDef[], states: InteractionStyleKind[] = []): Style {
  let style = widget.style;
  if (widget.styleRef) {
    const def = styles.find((s) => s.id === widget.styleRef);
    if (def) style = mergeDeep(style, def.style);
  }
  for (const s of states) {
    const o = widget.props.interactionStyles?.[s];
    if (o) style = mergeDeep(style, o);
  }
  return style;
}

export function projectViews(project: Project, pageId?: Id): AdaptiveView[] {
  const page = pageId ? project.pages[pageId] : undefined;
  if (page?.adaptiveViewIds?.length) return project.adaptiveViews.filter((v) => page.adaptiveViewIds!.includes(v.id));
  return project.adaptiveViews;
}
