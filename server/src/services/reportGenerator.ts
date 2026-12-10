import type { SwarmMetrics, SwarmSnapshot } from '../types.js';

/** Structured After-Action Incident Report payload for emergency operations export. */
export interface AfterActionReport {
  generatedAt: string;
  markdown: string;
  metrics: SwarmMetrics;
}

/**
 * Generates a Markdown After-Action Emergency Logistics Report from a swarm snapshot.
 * Extracted as a pure Single-Responsibility service outside SwarmEngine.
 */
export function buildAfterActionReport(snap: SwarmSnapshot): AfterActionReport {
  const generatedAt = new Date().toISOString();
  const theaterLabel = snap.theater === 'india' ? 'All-India National Grid' : 'Bengaluru Metro Grid';

  const lines = [
    '# AEGIS Swarm — After-Action Emergency Logistics Report',
    '',
    `- **Generated:** ${generatedAt}`,
    `- **Operational Theater:** ${theaterLabel}`,
    `- **Simulation Tick:** T${snap.tick} (${snap.running ? 'RUNNING' : 'PAUSED'}, ${snap.speedMultiplier}x)`,
    `- **Weather Posture:** ${snap.weather.condition} (${snap.weather.precipitationMm} mm/h rain, ${snap.weather.windSpeedKmh} km/h wind, Flood Risk ${snap.weather.floodRiskIndex}/100, Source: ${snap.weather.source})`,
    '',
    '## Operational KPIs',
    '| Metric | Value |',
    '|---|---|',
    `| Active Missions | ${snap.metrics.activeOrders} |`,
    `| Deliveries Completed | ${snap.metrics.deliveredOrders} |`,
    `| Total Supply Units Delivered | ${snap.metrics.totalUnitsDelivered} |`,
    `| Autonomous Reroutes & Handoffs | ${snap.metrics.autonomousReroutes} |`,
    `| Active Hazard Zones | ${snap.metrics.activeHazards} |`,
    `| Fleet Utilization | ${snap.metrics.fleetUtilizationPct}% |`,
    `| Swarm Efficiency Score | ${snap.metrics.swarmEfficiencyScore}/100 |`,
    '',
    `## Relief Missions (${snap.orders.length})`,
    ...snap.orders.map(
      (o) =>
        `- **[${o.status.toUpperCase()}]** ${o.title} (${o.totalUnits}u, priority: ${o.priority}) — Unit: ${o.assignedVehicleCallsign ?? 'Pending'}, Depot: ${o.assignedDepotName ?? 'Pending'}, Risk: ${o.riskScore}/100, Reroutes: ${o.rerouteCount}`
    ),
    '',
    `## Active Hazard Zones (${snap.hazards.length})`,
    ...(snap.hazards.length > 0
      ? snap.hazards.map(
          (h) =>
            `- **${h.name}** (${h.type.toUpperCase()} / ${h.severity}) — ${h.affectedEdgeIds.length} road corridors affected`
        )
      : ['- None currently active.']),
    '',
    '## Recent Multi-Agent Radio Transmissions (Last 10)',
    ...snap.messages
      .slice(0, 10)
      .map((m) => `- \`${m.timestamp}\` **${m.from} → ${m.to}** [${m.eventType}] ${m.summary} (${m.confidence}%)`),
    '',
  ];

  return { generatedAt, markdown: lines.join('\n'), metrics: snap.metrics };
}
