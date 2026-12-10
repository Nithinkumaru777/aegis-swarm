import { z } from 'zod';

const qty = z.number().int().min(0).max(500).optional();

/** Per-supply quantities (0-500 each); at least one must be positive. */
export const SupplyManifestSchema = z
  .strictObject({ medical: qty, water: qty, food: qty, rescue: qty, power: qty })
  .refine((obj) => Object.values(obj).some((v) => (v ?? 0) > 0), {
    error: 'At least one supply quantity must be greater than zero.',
  });

/** POST /api/orders body. */
export const CreateOrderSchema = z.strictObject({
  title: z.string().trim().min(3).max(140),
  targetNodeId: z.string().trim().regex(/^[a-z0-9-]{2,40}$/, { error: 'Invalid node id' }),
  priority: z.enum(['critical', 'high', 'medium']),
  requestedSupplies: SupplyManifestSchema,
});

/** POST /api/orders/nl body. */
export const NaturalLanguageCommandSchema = z.strictObject({ prompt: z.string().trim().min(5).max(320) });

/** POST /api/hazards body. */
export const CreateHazardSchema = z.strictObject({
  // Rendered inside Leaflet tooltips (HTML): markup characters are refused at the boundary as well as escaped.
  name: z.string().trim().min(3).max(100).regex(/^[^<>]*$/, { error: 'Hazard name must not contain < or >' }),
  type: z.enum(['flood', 'storm', 'landslide', 'roadblock']),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  x: z.number().min(0).max(1000),
  y: z.number().min(0).max(640),
  radius: z.number().min(30).max(130).optional(),
});

/** POST /api/weather body. */
export const WeatherModeSchema = z.strictObject({ preset: z.enum(['live', 'clear', 'monsoon', 'cyclone']) });

/** POST /api/simulation/control body. */
export const SimControlSchema = z.strictObject({
  running: z.boolean().optional(),
  speedMultiplier: z.number().min(0.5).max(4).optional(),
});

/** POST /api/theater body. */
export const TheaterSchema = z.strictObject({
  theater: z.enum(['india', 'bengaluru']),
});

/** POST /api/google/locate body. */
export const LocateSchema = z.strictObject({
  query: z.string().trim().min(2).max(100),
});

/** GET /api/routes/geometry query string. */
export const RouteGeometryQuerySchema = z.object({
  fromLat: z.coerce.number().min(-90).max(90),
  fromLng: z.coerce.number().min(-180).max(180),
  toLat: z.coerce.number().min(-90).max(90),
  toLng: z.coerce.number().min(-180).max(180),
});

/** DELETE /api/hazards/:id path parameter. */
export const HazardIdSchema = z.string().regex(/^haz-[a-f0-9-]{4,36}$/, { error: 'Invalid hazard id' });

/** Errors the swarm raises for a well-formed request it cannot honour; mapped to HTTP status by app.ts. */
export class SwarmRequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409
  ) {
    super(message);
    this.name = 'SwarmRequestError';
  }
}
