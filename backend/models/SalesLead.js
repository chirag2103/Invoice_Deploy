import mongoose from 'mongoose';

export const stages = [
  'New',
  'Contacted',
  'Qualified',
  'Quoted',
  'Won',
  'Lost',
];
export const closedStages = ['Won', 'Lost'];

const leadSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    company: { type: String, required: true },
    contact: String,
    source: String,
    requirement: { type: String, required: true },
    stage: { type: String, enum: stages, required: true },
    // Calendar date at the workshop, independent of the server time zone.
    followUp: String,
    quotation: { type: mongoose.Schema.Types.ObjectId, ref: 'Quotation' },
    history: [
      {
        date: { type: Date, default: Date.now },
        note: String,
        stage: String,
        followUp: String,
        quoteLabel: String,
      },
    ],
  },
  { timestamps: true, optimisticConcurrency: true },
);

leadSchema.index({ user: 1, followUp: 1, _id: 1 });
leadSchema.index(
  { user: 1, quotation: 1 },
  {
    unique: true,
    partialFilterExpression: { quotation: { $type: 'objectId' } },
  },
);

export default mongoose.model('SalesLead', leadSchema);
