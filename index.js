const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db     = require('../db');
const { authMiddleware, requireRole } = require('../middleware/auth');

// GET /api/teachers — كل المدرسين (المالك بس)
router.get('/', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT
        u.id, u.name, u.email, u.phone, u.is_active, u.avatar, u.created_at,
        t.id as teacher_id, t.subject,
        tp.monthly, tp.quarterly, tp.yearly, tp.status as pricing_status,
        COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'active') as active_students
      FROM users u
      JOIN teachers t ON t.user_id = u.id
      LEFT JOIN teacher_pricing tp ON tp.teacher_id = t.id
      LEFT JOIN subscriptions s ON s.teacher_id = t.id
      WHERE u.role = 'teacher'
      GROUP BY u.id, t.id, tp.monthly, tp.quarterly, tp.yearly, tp.status
      ORDER BY u.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// POST /api/teachers — إضافة مدرس جديد (المالك بس)
router.post('/', authMiddleware, requireRole('owner'), async (req, res) => {
  const client = await db.pool.connect();
  try {
    const { name, email, phone, subject, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'الاسم والإيميل والباسورد مطلوبين' });

    await client.query('BEGIN');

    const hash = await bcrypt.hash(password, 10);
    const userRes = await client.query(
      `INSERT INTO users (name, email, phone, password_hash, role, avatar)
       VALUES ($1, $2, $3, $4, 'teacher', '👨‍🏫') RETURNING *`,
      [name, email.toLowerCase(), phone, hash]
    );
    const user = userRes.rows[0];

    const teacherRes = await client.query(
      'INSERT INTO teachers (user_id, subject) VALUES ($1, $2) RETURNING *',
      [user.id, subject]
    );
    const teacher = teacherRes.rows[0];

    // Create empty pricing
    await client.query(
      'INSERT INTO teacher_pricing (teacher_id) VALUES ($1)',
      [teacher.id]
    );

    await client.query('COMMIT');
    res.status(201).json({ ...user, teacher_id: teacher.id, subject });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(400).json({ error: 'الإيميل مسجّل بالفعل' });
    console.error(err);
    res.status(500).json({ error: 'خطأ في السيرفر' });
  } finally {
    client.release();
  }
});

// PUT /api/teachers/:id — تعديل مدرس (المالك بس)
router.put('/:id', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    const { name, phone, subject, is_active } = req.body;
    await db.query(
      'UPDATE users SET name=$1, phone=$2, is_active=$3, updated_at=NOW() WHERE id=$4',
      [name, phone, is_active, req.params.id]
    );
    if (subject) {
      await db.query(
        'UPDATE teachers SET subject=$1 WHERE user_id=$2',
        [subject, req.params.id]
      );
    }
    res.json({ message: 'تم التعديل' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// DELETE /api/teachers/:id — حذف مدرس (المالك بس)
router.delete('/:id', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    await db.query('DELETE FROM users WHERE id = $1 AND role = $2', [req.params.id, 'teacher']);
    res.json({ message: 'تم الحذف' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// ── PRICING ────────────────────────────────────────

// GET /api/teachers/pricing — أسعار كل المدرسين (المالك)
router.get('/pricing', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT tp.*, u.name as teacher_name, t.subject
      FROM teacher_pricing tp
      JOIN teachers t ON tp.teacher_id = t.id
      JOIN users u ON t.user_id = u.id
      ORDER BY u.name
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// POST /api/teachers/pricing/propose — المدرس يقترح سعره
router.post('/pricing/propose', authMiddleware, requireRole('teacher'), async (req, res) => {
  try {
    const { monthly, quarterly, yearly } = req.body;
    const { rows: t } = await db.query('SELECT id FROM teachers WHERE user_id=$1', [req.user.id]);
    if (!t[0]) return res.status(404).json({ error: 'المدرس غير موجود' });

    await db.query(`
      UPDATE teacher_pricing
      SET monthly=$1, quarterly=$2, yearly=$3, status='pending', proposed_at=NOW()
      WHERE teacher_id=$4
    `, [monthly, quarterly, yearly, t[0].id]);

    res.json({ message: 'تم إرسال طلب الأسعار للمالك' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// PUT /api/teachers/pricing/:id/approve — المالك يوافق
router.put('/pricing/:id/approve', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    await db.query(`
      UPDATE teacher_pricing
      SET status='approved', approved_at=NOW(), approved_by=$1
      WHERE id=$2
    `, [req.user.id, req.params.id]);
    res.json({ message: 'تمت الموافقة على الأسعار' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// PUT /api/teachers/pricing/:id/reject — المالك يرفض
router.put('/pricing/:id/reject', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    await db.query(
      "UPDATE teacher_pricing SET status='rejected' WHERE id=$1",
      [req.params.id]
    );
    res.json({ message: 'تم رفض طلب الأسعار' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

module.exports = router;
