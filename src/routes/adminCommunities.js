const express = require('express');
const mongoose = require('mongoose');
const Community = require('../models/Community');
const Biodata = require('../models/Biodata');
const { protect, adminProtect } = require('../middleware/auth');
const {
  ensurePredefinedCommunitiesSeeded,
  findOrCreateCommunity,
  normalizeCommunityName,
  updateCommunityStatus,
  validateCommunityName,
} = require('../services/communityService');

const router = express.Router();
router.use(protect, adminProtect);

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function computeSummaryAndCounts() {
  const [total, active, userSubmitted, pending, disabled, casteAgg] = await Promise.all([
    Community.countDocuments(),
    Community.countDocuments({ status: 'active' }),
    Community.countDocuments({ source: 'user_submitted' }),
    Community.countDocuments({ status: 'pending' }),
    Community.countDocuments({ status: 'disabled' }),
    Biodata.aggregate([
      {
        $match: {
          isPublic: true,
          isDeleted: { $ne: true },
          isBlocked: { $ne: true },
          'personalInfo.caste': { $exists: true, $ne: '' },
        },
      },
      {
        $group: {
          _id: { $toLower: { $trim: { input: '$personalInfo.caste' } } },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const countMap = new Map(casteAgg.map((row) => [row._id, row.count]));
  return {
    summary: { total, active, userSubmitted, pending, disabled },
    countMap,
  };
}

// ── GET /api/admin/communities ─ searchable paginated list + counts ───────────
router.get('/', async (req, res) => {
  try {
    await ensurePredefinedCommunitiesSeeded();

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 12));
    const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
    const sourceFilter = String(req.query.source || 'all').trim().toLowerCase();
    const search = String(req.query.search || '').trim();

    const query = {};
    if (['active', 'pending', 'disabled'].includes(statusFilter)) {
      query.status = statusFilter;
    }
    if (['predefined', 'user_submitted', 'admin', 'legacy'].includes(sourceFilter)) {
      query.source = sourceFilter;
    }
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ name: rx }, { hindiName: rx }, { aliases: rx }];
    }

    const [items, totalMatching, meta] = await Promise.all([
      Community.find(query)
        .sort({ status: 1, name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Community.countDocuments(query),
      computeSummaryAndCounts(),
    ]);

    const communities = items.map((doc) => {
      const keys = new Set([doc.normalizedName, ...(doc.aliases || [])]);
      let publicProfileCount = 0;
      for (const k of keys) {
        publicProfileCount += meta.countMap.get(k) || 0;
      }
      return {
        ...doc,
        publicProfileCount,
      };
    });

    res.json({
      communities,
      summary: meta.summary,
      pagination: {
        currentPage: page,
        totalPages: Math.max(1, Math.ceil(totalMatching / limit)),
        total: totalMatching,
        limit,
      },
    });
  } catch (err) {
    console.error('[AdminCommunities] list error:', err.message);
    res.status(500).json({ message: 'Failed to load communities' });
  }
});

// ── POST /api/admin/communities ─ admin creates a community ───────────────────
router.post('/', async (req, res) => {
  try {
    const { name, hindiName = '', aliases = [], status = 'active' } = req.body || {};
    const check = validateCommunityName(name);
    if (!check.valid) {
      return res.status(400).json({ message: check.reason });
    }
    const existing = await Community.findOne({ normalizedName: check.normalizedName });
    if (existing) {
      return res.status(409).json({ message: `Community "${existing.name}" already exists.` });
    }

    const safeStatus = ['active', 'pending', 'disabled'].includes(status) ? status : 'active';
    const cleanAliases = Array.isArray(aliases)
      ? Array.from(new Set(aliases.map((a) => normalizeCommunityName(a).normalized).filter(Boolean)))
      : [];

    const result = await findOrCreateCommunity(check.displayName, {
      source: 'admin',
      isPublic: true,
      forceStatus: safeStatus,
    });

    const updated = await Community.findByIdAndUpdate(
      result.community._id,
      {
        $set: {
          hindiName: String(hindiName || '').trim(),
          aliases: cleanAliases,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    res.status(201).json({ community: updated });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ message: err.message });
    console.error('[AdminCommunities] create error:', err.message);
    res.status(500).json({ message: 'Failed to create community' });
  }
});

// ── PATCH /api/admin/communities/:id ─ edit display name, Hindi label, aliases, status
// Never mutates users' saved biodata records when renaming/disabling
router.patch('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Community not found' });
    }
    const doc = await Community.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Community not found' });

    const { name, hindiName, aliases, status } = req.body || {};

    if (name !== undefined) {
      const check = validateCommunityName(name);
      if (!check.valid) return res.status(400).json({ message: check.reason });
      const conflict = await Community.findOne({
        normalizedName: check.normalizedName,
        _id: { $ne: doc._id },
      });
      if (conflict) {
        return res.status(409).json({
          message: `Another community "${conflict.name}" already uses that normalized name.`,
        });
      }
      // Keep previous normalized name as an alias so legacy biodata filters continue matching!
      if (doc.normalizedName !== check.normalizedName && !doc.aliases.includes(doc.normalizedName)) {
        doc.aliases.push(doc.normalizedName);
      }
      doc.name = check.displayName;
      doc.normalizedName = check.normalizedName;
    }

    if (hindiName !== undefined) {
      doc.hindiName = String(hindiName || '').trim().slice(0, 80);
    }

    if (Array.isArray(aliases)) {
      doc.aliases = Array.from(
        new Set(aliases.map((a) => normalizeCommunityName(a).normalized).filter(Boolean))
      );
    }

    if (status !== undefined) {
      if (!['active', 'pending', 'disabled'].includes(status)) {
        return res.status(400).json({ message: 'Invalid status value' });
      }
      doc.status = status;
    }

    await doc.save();
    res.json({ community: doc });
  } catch (err) {
    console.error('[AdminCommunities] patch error:', err.message);
    res.status(500).json({ message: 'Failed to update community' });
  }
});

// ── PATCH /api/admin/communities/:id/status ─ quick status transition ──────────
router.patch('/:id/status', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Community not found' });
    }
    const updated = await updateCommunityStatus(req.params.id, req.body?.status);
    res.json({ community: updated });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ message: err.message });
    res.status(500).json({ message: 'Failed to update status' });
  }
});

// ── POST /api/admin/communities/:id/merge ─ merge confirmed duplicate into targetId
// Preserves biodata documents intact while adding source aliases into target
router.post('/:id/merge', async (req, res) => {
  try {
    const { targetId } = req.body || {};
    if (
      !mongoose.Types.ObjectId.isValid(req.params.id) ||
      !mongoose.Types.ObjectId.isValid(targetId) ||
      req.params.id === targetId
    ) {
      return res.status(400).json({ message: 'Valid distinct target community ID is required' });
    }

    const [sourceDoc, targetDoc] = await Promise.all([
      Community.findById(req.params.id),
      Community.findById(targetId),
    ]);
    if (!sourceDoc || !targetDoc) {
      return res.status(404).json({ message: 'Source or target community not found' });
    }

    const mergedAliases = new Set([
      ...(targetDoc.aliases || []),
      sourceDoc.normalizedName,
      ...(sourceDoc.aliases || []),
    ]);
    mergedAliases.delete(targetDoc.normalizedName);

    targetDoc.aliases = Array.from(mergedAliases);
    await targetDoc.save();

    sourceDoc.status = 'disabled';
    sourceDoc.mergedInto = targetDoc._id;
    await sourceDoc.save();

    res.json({
      success: true,
      target: targetDoc,
      mergedSourceId: String(sourceDoc._id),
    });
  } catch (err) {
    console.error('[AdminCommunities] merge error:', err.message);
    res.status(500).json({ message: 'Failed to merge communities' });
  }
});

module.exports = router;
