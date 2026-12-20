import { memo, type KeyboardEvent } from "react";
import {
  AlertIcon,
  BowlIcon,
  BrainIcon,
  BrowserIcon,
  BucketIcon,
  DatabaseIcon,
  GatewayIcon,
  HostingIcon,
  LambdaIcon,
  WaveIcon,
  WorkflowIcon,
} from "../components/icons";
import { EDGES, NODES, NODE_BY_ID, VIEW_H, VIEW_W, ZONES } from "./architecture";
import { overlaysAt, packetsAt, toPointsAttr } from "./engine";
import type { IconName, SimNode, Step } from "./types";

const ICONS: Record<IconName, typeof BowlIcon> = {
  browser: BrowserIcon,
  hosting: HostingIcon,
  gateway: GatewayIcon,
  lambda: LambdaIcon,
  workflow: WorkflowIcon,
  bucket: BucketIcon,
  database: DatabaseIcon,
  wave: WaveIcon,
  brain: BrainIcon,
  alert: AlertIcon,
};

interface NodeProps {
  node: SimNode;
  active: boolean;
  dim: boolean;
  selected: boolean;
  build: boolean;
  index: number;
  onSelect: (id: string) => void;
}

const NodeView = memo(function NodeView({ node, active, dim, selected, build, index, onSelect }: NodeProps) {
  const Icon = ICONS[node.icon];
  const left = node.x - node.w / 2;
  const top = node.y - node.h / 2;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(node.id);
    }
  };
  const className = ["sim-node", active && "active", dim && "dim", selected && "selected"].filter(Boolean).join(" ");
  // The outer group only positions the node (SVG transform attribute). The entrance animation runs on the inner
  // group, because a CSS transform on the outer group would replace the positioning transform.
  return (
    <g
      className={className}
      transform={`translate(${left} ${top})`}
      role="button"
      tabIndex={0}
      aria-label={`${node.service} ${node.title}. ${node.sub}. Press Enter for details.`}
      onClick={() => onSelect(node.id)}
      onKeyDown={onKey}
    >
      <g className={build ? "sim-build" : undefined} style={build ? { animationDelay: `${300 + index * 130}ms` } : undefined}>
        <rect className="sim-node-halo" width={node.w} height={node.h} />
        <rect className="sim-node-body" width={node.w} height={node.h} />
        <rect className={`sim-stripe-${node.kind}`} width={6} height={node.h} />
        <Icon className="sim-icon" x={16} y={node.h / 2 - 15} width={30} height={30} />
        <text className="sim-service" x={56} y={23}>
          {node.service}
        </text>
        <text className="sim-title" x={56} y={46}>
          {node.title}
        </text>
        <text className="sim-sub" x={56} y={64}>
          {node.sub}
        </text>
      </g>
    </g>
  );
});

const Backdrop = memo(function Backdrop() {
  return (
    <>
      <defs>
        <filter id="sim-glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <pattern id="sim-dots" width="28" height="28" patternUnits="userSpaceOnUse">
          <rect x="13" y="13" width="2" height="2" fill="#7db8f5" opacity="0.14" />
        </pattern>
      </defs>
      <rect width={VIEW_W} height={VIEW_H} fill="url(#sim-dots)" />
      {ZONES.map((z) => (
        <g key={z.id}>
          <rect className="sim-zone" x={z.x} y={z.y} width={z.w} height={z.h} />
          <text className="sim-zone-label" x={z.x + 14} y={z.y + 24}>
            {z.label}
          </text>
        </g>
      ))}
    </>
  );
});

interface EdgesProps {
  lit: string[];
  build: boolean;
}

const EdgesLayer = memo(function EdgesLayer({ lit, build }: EdgesProps) {
  return (
    <g>
      {EDGES.map((e, i) => {
        const on = lit.includes(e.id);
        const pts = toPointsAttr(e.points);
        return (
          <g key={e.id}>
            <polyline className={`sim-edge-glow ${on ? "lit" : ""}`} points={pts} />
            <polyline
              className={`sim-edge ${on ? "lit" : ""} ${build ? "sim-edge-build" : ""}`}
              style={build ? { animationDelay: `${600 + i * 90}ms` } : undefined}
              points={pts}
            />
          </g>
        );
      })}
    </g>
  );
});

interface NodesProps {
  step: Step;
  selected: string | null;
  onSelect: (id: string) => void;
}

const NodesLayer = memo(function NodesLayer({ step, selected, onSelect }: NodesProps) {
  const focus = new Set(step.focus);
  return (
    <g>
      {NODES.map((n, i) => (
        <NodeView
          key={n.id}
          node={n}
          index={i}
          build={Boolean(step.overview)}
          active={!step.overview && focus.has(n.id)}
          dim={!step.overview && !focus.has(n.id)}
          selected={selected === n.id}
          onSelect={onSelect}
        />
      ))}
    </g>
  );
});

interface Props {
  step: Step;
  /** Milliseconds into the step. Only the moving parts depend on this. */
  t: number;
  selected: string | null;
  onSelect: (id: string) => void;
}

/** The architecture as one SVG: static layers are memoised, only packets and captions follow the clock. */
export default function Diagram({ step, t, selected, onSelect }: Props) {
  const packets = packetsAt(step, t);
  const overlays = overlaysAt(step, t);

  return (
    <svg
      className="sim-svg h-full w-full"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      role="group"
      aria-label="System architecture diagram"
    >
      <Backdrop />
      <EdgesLayer lit={step.edges} build={Boolean(step.overview)} />
      <NodesLayer step={step} selected={selected} onSelect={onSelect} />

      <g aria-hidden="true">
        {packets.map((p) => {
          const fade = Math.min(1, p.progress * 8, (1 - p.progress) * 8);
          return (
            <g key={`${step.id}-${p.key}`} transform={`translate(${p.x} ${p.y})`} opacity={fade}>
              <rect className={`sim-packet ${p.tone}`} x={-7} y={-7} width={14} height={14} />
              {p.label && (
                <text className={`sim-packet-label ${p.tone}`} y={-16} textAnchor="middle">
                  {p.label}
                </text>
              )}
            </g>
          );
        })}

        {overlays.map((o) => {
          const node = NODE_BY_ID[o.node];
          const width = Math.max(90, o.text.length * 7.6 + 24);
          const x = Math.min(VIEW_W - width - 8, node.x - width / 2);
          const y = node.y - node.h / 2 - 38;
          return (
            <g key={`${step.id}-${o.node}-${o.at}`} transform={`translate(${x} ${y})`}>
              <rect className={`sim-overlay-box ${o.tone ?? "info"}`} width={width} height={28} />
              <text className="sim-overlay-text" x={12} y={19}>
                {o.text}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
