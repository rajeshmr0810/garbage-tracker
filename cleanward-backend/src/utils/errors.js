export class AppError extends Error {
  constructor(status, message, code = "BAD_REQUEST", details = undefined) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`, "NOT_FOUND"));
}

export function errorHandler(err, _req, res, _next) {
  const status = err.status || (err.type === "entity.parse.failed" ? 400 : 500);
  const code = err.code || (status === 400 ? "INVALID_JSON" : "INTERNAL_ERROR");
  const message =
    status >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message || "Unexpected error";

  if (status >= 500) {
    console.error("[CleanWard API Error]", err);
  }

  res.status(status).json({
    ok: false,
    error: {
      code,
      message,
      ...(err.details ? { details: err.details } : {})
    }
  });
}
