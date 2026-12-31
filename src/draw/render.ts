// Puts a scene on the screen as SVG. All the decisions are made in scene.ts; this only draws them.
import { svgElement } from './element.ts';
import type { Scene, SceneLabel } from './scene.ts';

const curveClass = (line: number | null): string => (line === null ? 'curve-none' : `curve-${(line % 6) + 1}`);
const path = (d: string, className: string): SVGPathElement => svgElement('path', { d, class: className });

function labelParts(label: SceneLabel): readonly SVGElement[] {
  const { rect, leader } = label;
  const middle = rect.top + rect.height / 2;
  const text = svgElement('text', { x: rect.left + rect.width / 2, y: middle, class: `label label-${label.kind} ${curveClass(label.line)}`, 'data-id': label.id }, [label.text]);
  const plate = label.hasPlate ? [svgElement('rect', { x: rect.left, y: rect.top, width: rect.width, height: rect.height, rx: 4, class: 'plate' })] : [];
  if (leader === null) return [...plate, text];
  const [from, to] = leader;
  return [svgElement('line', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, class: 'leader' }), ...plate, text];
}

export interface RenderOptions {
  /** True when the labels have just been worked out, so that they may fade in (spec 4.8). */
  readonly fadesLabels: boolean;
}

export function sceneElements(scene: Scene, { fadesLabels }: RenderOptions): readonly SVGElement[] {
  const elements: SVGElement[] = [];
  for (const region of scene.regions) elements.push(path(region.d, `region ${curveClass(region.line)}`));
  if (scene.polarGrid !== null) {
    elements.push(...scene.polarGrid.circles.map((circle) => svgElement('circle', { cx: circle.x, cy: circle.y, r: circle.r, class: 'grid' })), path(scene.polarGrid.rays, 'grid'));
  }
  elements.push(path(scene.grid, 'grid'), path(scene.axes, 'axis'), path(scene.arrows, 'arrow'));
  elements.push(path(scene.asymptotes, 'asymptote'));
  if (scene.ray !== null) elements.push(path(scene.ray, 'ray'));
  elements.push(...scene.curves.filter((curve) => curve.d !== '').map((curve) => path(curve.d, `curve ${curve.look} ${curveClass(curve.line)}`)));
  elements.push(...scene.tickTexts.map((tick) => svgElement('text', { x: tick.x, y: tick.y, class: 'tick', 'text-anchor': tick.anchor }, [tick.text])));
  elements.push(...scene.dots.map((dot) => svgElement('circle', { cx: dot.x, cy: dot.y, r: 4.5, class: `dot ${dot.hollow ? 'hollow' : ''} ${curveClass(dot.line)}`, 'data-id': dot.id })));
  elements.push(svgElement('g', { class: fadesLabels ? 'labels fresh' : 'labels' }, scene.labels.flatMap(labelParts)));
  if (scene.trace !== null) {
    elements.push(svgElement('circle', { cx: scene.trace.x, cy: scene.trace.y, r: 9, class: `trace ${curveClass(scene.trace.line)}` }));
  }
  return elements;
}
