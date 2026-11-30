import type {NextFunction, Request, Response} from 'express';

interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message: string;
}) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;

    const existing = buckets.get(key) ?? {timestamps: []};
    existing.timestamps = existing.timestamps.filter((ts) => ts > cutoff);

    if (existing.timestamps.length >= options.maxRequests) {
      res.status(429).json({error: options.message});
      return;
    }

    existing.timestamps.push(now);
    buckets.set(key, existing);

    // Opportunistic cleanup to keep memory bounded
    if (buckets.size > 1000) {
      for (const [k, b] of buckets.entries()) {
        if (b.timestamps.every((ts) => ts <= cutoff)) {
          buckets.delete(k);
        }
      }
    }

    next();
  };
}
