const mongoose = require('mongoose');

const aiModelSchema = new mongoose.Schema({
    modelId: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    modelName: {
        type: String,
        required: true,
        trim: true
    },
    providerName: {
        type: String,
        default: 'system',
        trim: true
    },
    category: {
        type: String,
        enum: ['chat'],
        default: 'chat'
    },
    supportsVision: {
        type: Boolean,
        default: false
    },
    supportsReasoning: {
        type: Boolean,
        default: false
    },
    description: {
        type: String,
        default: '',
        trim: true
    },
    isActive: {
        type: Boolean,
        default: true,
        index: true
    },
    isDefault: {
        type: Boolean,
        default: false,
        index: true
    },
    sortOrder: {
        type: Number,
        default: 100
    },
    upstreamAvailable: {
        type: Boolean,
        default: true
    },
    source: {
        type: String,
        enum: ['aichat'],
        default: 'aichat'
    },
    lastSyncedAt: {
        type: Date,
        default: null
    },
    lastLatencyMs: {
        type: Number,
        default: null
    },
    lastTestedAt: {
        type: Date,
        default: null
    },
    lastTestStatus: {
        type: String,
        enum: ['idle', 'ok', 'error'],
        default: 'idle'
    },
    lastTestError: {
        type: String,
        default: ''
    }
}, {
    timestamps: true
});

aiModelSchema.index({ sortOrder: 1, createdAt: 1 });

module.exports = mongoose.model('AiModel', aiModelSchema);
