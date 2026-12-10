import React from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { Panel } from '../ui/Panel';
import { Key } from '../ui/controls';
import { IconClose } from '../ui/icons';
import { SPRING } from '../ui/motion';

/** Live multi-city flood risk alert state displayed above the command map. */
export interface FloodAlertState {
  alertMessage: string;
  targetName: string;
  nearestDepotName: string;
  floodRiskIndex: number;
  analysisSource: string;
  weatherProvider: string;
  topRiskCities: Array<{
    nodeId: string;
    cityName: string;
    floodRiskIndex: number;
    precipitationMm: number;
    forecast24hMm: number;
  }>;
}

interface AlertBannersProps {
  floodAlert: FloodAlertState | null;
  briefing: { text: string; source: string } | null;
  onDismissFloodAlert: () => void;
  onDismissBriefing: () => void;
}

/** Renders dismissible AI Flood Forecast alerts and Executive Situation Briefings above the map. */
export const AlertBanners: React.FC<AlertBannersProps> = ({
  floodAlert,
  briefing,
  onDismissFloodAlert,
  onDismissBriefing,
}) => (
  <>
    <AnimatePresence initial={false}>
      {floodAlert && (
        <m.div
          key="flood-alert"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={SPRING}
          className="overflow-hidden pb-1 pr-1"
        >
          <Panel
            label="Live AI Flood Forecast & Auto-Deploy Alert"
            plate="AL"
            title="AI Flood Forecast & Area Alert"
            meta={`${floodAlert.analysisSource} · ${floodAlert.weatherProvider}`}
            actions={
              <Key tone="paper" size="sm" onClick={onDismissFloodAlert} aria-label="Dismiss flood alert" icon={<IconClose />}>
                Dismiss
              </Key>
            }
          >
            <div className="space-y-3 p-4">
              <p className="border-l-4 border-red bg-red/10 px-3 py-2 font-mono text-[12px] font-bold text-ink">
                {floodAlert.alertMessage}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {floodAlert.topRiskCities.map((c) => (
                  <div key={c.nodeId} className="border-[1.5px] border-ink bg-concrete px-3 py-2 font-mono text-[11px]">
                    <div className="font-extrabold text-ink">{c.cityName}</div>
                    <div className="mt-1 flex items-center justify-between text-[10px]">
                      <span className={c.floodRiskIndex >= 65 ? 'font-bold text-red' : 'text-ink-2'}>
                        Risk {c.floodRiskIndex}/100
                      </span>
                      <span className="text-ink-2">
                        {c.precipitationMm}mm · 24h {c.forecast24hMm}mm
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Panel>
        </m.div>
      )}
    </AnimatePresence>

    <AnimatePresence initial={false}>
      {briefing && (
        <m.div
          key="briefing"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={SPRING}
          className="overflow-hidden pb-1 pr-1"
        >
          <Panel
            label="AI Executive Situation Briefing"
            plate="AI"
            variant="ink"
            title="Executive situation briefing"
            meta={`Source · ${briefing.source}`}
            actions={
              <Key tone="paper" size="sm" onClick={onDismissBriefing} aria-label="Dismiss situation briefing" icon={<IconClose />}>
                Dismiss
              </Key>
            }
          >
            <div className="divide-y divide-ink/15 bg-panel px-5 py-3 text-[13.5px] leading-relaxed font-semibold text-ink">
              {briefing.text
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
                .map((line, i) => (
                  <p key={i} className="py-2">
                    {line}
                  </p>
                ))}
            </div>
          </Panel>
        </m.div>
      )}
    </AnimatePresence>
  </>
);
