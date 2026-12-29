const express = require('express');
const { getActiveCommunities } = require('../services/communityService');

const router = express.Router();

// ── GET /api/communities ─ public list of active communities (never exposes private submitters)
router.get('/', async (req, res) => {
  try {
    const communities = await getActiveCommunities();
    res.json({
      communities,
      total: communities.length,
    });
  } catch (err) {
    console.error('[Communities] public fetch error:', err.message);
    res.status(500).json({ message: 'Failed to load community directory' });
  }
});

module.exports = router;
