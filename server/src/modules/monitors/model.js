import { Schema } from 'mongoose'
import { resultFields } from './checks.js'

// # Store the endpoint ID separately from the editable monitor name
const monitorSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    targetId: { type: String, required: true, immutable: true },
    // # Only custom monitors have a URL. Keep it private to the owner.
    url: { type: String, immutable: true, maxlength: 2048 },
    kind: { type: String, immutable: true, enum: ['website', 'api'] },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    intervalSec: { type: Number, required: true, enum: [60, 300] },
    enabled: { type: Boolean, required: true, default: true },
    state: {
      status: {
        type: String,
        enum: ['pending', 'paused', 'up', 'suspect', 'down'],
        required: true,
      },
      firstFailureAt: Number,
    },
    nextCheckAt: { type: Date, default: null },
    // # The worker owns a short lease. Keep the last result for fast dashboard reads.
    leaseToken: String,
    leaseUntil: Date,
    lastCheck: { type: new Schema(resultFields, { _id: false }), default: null },
    archivedAt: { type: Date, default: null },
    revision: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
)

// # A paused monitor still owns its slot. Archiving frees the slot for a new history.
monitorSchema.index(
  { ownerId: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { archivedAt: null } },
)
monitorSchema.index({ ownerId: 1, archivedAt: 1, createdAt: -1 })
monitorSchema.index({ enabled: 1, nextCheckAt: 1 })

export async function createMonitorModel(database) {
  const Monitor = database.model('Monitor', monitorSchema)
  await Monitor.init()
  return Monitor
}
