import { Router } from 'express';
import { popularCatalog } from '../data/popularCatalog.js';
import { publicMessage } from '../config/security.js';

/**
 * @param {Function} getCatalogDb
 * @param {{ requireSession?: Function }} [options] - guard applied to writes
 */
export function createCatalogRouter(getCatalogDb, options = {}) {
  const router = Router();
  const requireSession =
    typeof options.requireSession === 'function' ? options.requireSession : (_req, _res, next) => next();
  let seeded = false;

  async function getCollection() {
    const db = typeof getCatalogDb === 'function' ? await getCatalogDb() : getCatalogDb;
    if (!db) return null;
    const col = db.collection('global_catalog');
    await col.createIndex({ barcode: 1 }, { unique: true }).catch(() => {});

    if (!seeded) {
      seeded = true;
      for (const item of popularCatalog) {
        const barcode = String(item.barcode || '').trim();
        const name = String(item.name || '').trim();
        if (!barcode || !name) continue;
        await col.updateOne(
          { barcode },
          {
            $setOnInsert: {
              barcode,
              name,
              category: item.category || 'Kirana',
              createdAt: new Date()
            }
          },
          { upsert: true }
        ).catch(() => {});
      }
    }

    return col;
  }

  router.get('/:barcode', async (req, res) => {
    const barcode = String(req.params.barcode || '').trim();
    if (!barcode) return res.status(400).json({ found: false, error: 'Barcode required' });

    try {
      const col = await getCollection();
      if (col) {
        const doc = await col.findOne({ barcode });
        if (doc?.name) {
          return res.json({ found: true, source: 'global_catalog', name: doc.name, barcode });
        }
      }
      return res.json({ found: false, barcode });
    } catch (err) {
      return res.status(500).json({ found: false, error: publicMessage(err, 'Catalog lookup failed') });
    }
  });

  router.post('/upsert', requireSession, async (req, res) => {
    const barcode = String(req.body?.barcode || '').trim();
    const name = String(req.body?.name || '').trim();
    const category = String(req.body?.category || 'Kirana').trim();

    if (!barcode || !name) {
      return res.status(400).json({ ok: false, error: 'barcode and name are required' });
    }

    try {
      const col = await getCollection();
      if (col) {
        await col.updateOne(
          { barcode },
          {
            $set: { name, category, updatedAt: new Date() },
            $setOnInsert: { barcode, createdAt: new Date() }
          },
          { upsert: true }
        );
      }
      return res.json({ ok: true, barcode, name });
    } catch (err) {
      return res.status(500).json({ ok: false, error: publicMessage(err, 'Catalog update failed') });
    }
  });

  return router;
}
