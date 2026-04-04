const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db     = require('../db');
const { authMiddleware, requireRole } = require('../middleware/auth');
const { sendActivationEmail, sendRenewalReminderEmail } = require('../services/email');
const { sendActivationWhatsApp, sendRenewalReminderWhatsApp } = require('../services/whatsapp');

// GET /api/students — كل الطلاب (المالك / المدرس)
router.get('/', authMiddleware, requireRole('owner', 'teacher'), async (req, res) => {
  try {
    let query, params = [];

    if (req.user.role === 'owner') {
      query = `
        SELECT
          u.id, u.name, u.email, u.phone, u.is_active, u.avatar, u.created_at,
          s.plan, s.status as sub_status, s.expires_at, s.starts_at,
          t_user.name as teacher_name, t.subject
        FROM users u
        LEFT JOIN subscriptions s ON s.student_id = u.id AND s.status IN ('active','pending')
        LEFT JOIN teachers t ON s.teacher_id = t.id
        LEFT JOIN users t_user ON t.user_id = t_user.id
        WHERE u.role = 'student'
        ORDER BY u.created_at DESC
      `;
    } else {
      // المدرس يشوف طلابه بس
      const { rows: tRows } = await db.query('SELECT id FROM teachers WHERE user_id=$1', [req.user.id]);
      const tId = tRows[0]?.id;
      query = `
        SELECT
          u.id, u.name, u.email, u.phone, u.is_active, u.avatar, u.created_at,
          s.plan, s.status as sub_status, s.expires_at, s.starts_at, s.id as sub_id
        FROM users u
        JOIN subscriptions s ON s.student_id = u.id
        WHERE u.role = 'student' AND s.teacher_id = $1
        ORDER BY u.created_at DESC
      `;
      params = [tId];
    }

    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// GET /api/students/pending — طلبات التفعيل المعلقة (المالك بس)
router.get('/pending', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT
        u.id, u.name, u.email, u.phone, u.created_at,
        s.id as sub_id, s.plan, s.amount, s.created_at as requested_at,
        t_user.name as teacher_name, t.subject
      FROM users u
      JOIN subscriptions s ON s.student_id = u.id AND s.status = 'pending'
      JOIN teachers t ON s.teacher_id = t.id
      JOIN users t_user ON t.user_id = t_user.id
      ORDER BY s.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// POST /api/students/register — تسجيل طالب جديد
router.post('/register', async (req, res) => {
  const client = await db.pool.connect();
  try {
    const { name, email, phone, teacherId, plan } = req.body;
    if (!name || !email || !phone || !teacherId || !plan)
      return res.status(400).json({ error: 'بيانات ناقصة' });

    // Get teacher pricing
    const { rows: pricing } = await db.query(
      "SELECT * FROM teacher_pricing WHERE teacher_id=$1 AND status='approved'",
      [teacherId]
    );
    if (!pricing[0]) return res.status(400).json({ error: 'المدرس ليس لديه أسعار معتمدة بعد' });

    const amount = pricing[0][plan] || 0;

    // Generate temp password
    const tempPass = Math.random().toString(36).slice(-8) + '@' + Math.floor(Math.random() * 90 + 10);
    const hash     = await bcrypt.hash(tempPass, 10);

    await client.query('BEGIN');

    const userRes = await client.query(
      `INSERT INTO users (name, email, phone, password_hash, role, avatar)
       VALUES ($1, $2, $3, $4, 'student', '🎓') RETURNING *`,
      [name, email.toLowerCase(), phone, hash]
    );
    const student = userRes.rows[0];

    await client.query(
      `INSERT INTO subscriptions (student_id, teacher_id, plan, amount, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [student.id, teacherId, plan, amount]
    );

    await client.query('COMMIT');
    res.status(201).json({ message: 'تم إرسال طلب التسجيل — انتظر تفعيل المالك' });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(400).json({ error: 'الإيميل مسجّل بالفعل' });
    console.error(err);
    res.status(500).json({ error: 'خطأ في السيرفر' });
  } finally {
    client.release();
  }
});

// POST /api/students/subscriptions/:subId/activate — تفعيل اشتراك (المالك بس)
router.post('/subscriptions/:subId/activate', authMiddleware, requireRole('owner'), async (req, res) => {
  const client = await db.pool.connect();
  try {
    const { notes } = req.body;
    const { subId } = req.params;

    // Get subscription details
    const { rows } = await client.query(`
      SELECT s.*, u.name as student_name, u.email, u.phone,
             t_user.name as teacher_name, s.plan
      FROM subscriptions s
      JOIN users u ON s.student_id = u.id
      JOIN teachers t ON s.teacher_id = t.id
      JOIN users t_user ON t.user_id = t_user.id
      WHERE s.id = $1 AND s.status = 'pending'
    `, [subId]);

    if (!rows[0]) return res.status(404).json({ error: 'الاشتراك غير موجود أو مفعّل بالفعل' });
    const sub = rows[0];

    // Calculate expiry
    const now = new Date();
    const durations = { monthly: 30, quarterly: 90, yearly: 365 };
    const expires = new Date(now);
    expires.setDate(expires.getDate() + (durations[sub.plan] || 30));

    // Get student's temp password (we need to reset it for display)
    const tempPass = Math.random().toString(36).slice(-8) + '@Aq' + Math.floor(Math.random() * 90 + 10);
    const hash     = await bcrypt.hash(tempPass, 10);

    await client.query('BEGIN');

    // Activate subscription
    await client.query(`
      UPDATE subscriptions
      SET status='active', starts_at=$1, expires_at=$2, activated_by=$3, activated_at=NOW(), notes=$4
      WHERE id=$5
    `, [now, expires, req.user.id, notes, subId]);

    // Set student password
    await client.query(
      'UPDATE users SET password_hash=$1, updated_at=NOW() WHERE id=$2',
      [hash, sub.student_id]
    );

    await client.query('COMMIT');

    // Send email + whatsapp
    const notifData = {
      studentName: sub.student_name,
      teacherName: sub.teacher_name,
      email:       sub.email,
      password:    tempPass,
      plan:        sub.plan,
      expiresAt:   expires,
    };

    const results = await Promise.allSettled([
      sendActivationEmail({ to: sub.email, ...notifData }),
      sub.phone ? sendActivationWhatsApp({ phone: sub.phone, ...notifData }) : Promise.resolve(),
    ]);

    // Log notifications
    for (const [i, r] of results.entries()) {
      await db.query(
        `INSERT INTO notifications (user_id, type, channel, status)
         VALUES ($1, 'activation', $2, $3)`,
        [sub.student_id, i === 0 ? 'email' : 'whatsapp', r.status === 'fulfilled' ? 'sent' : 'failed']
      );
    }

    res.json({
      message: 'تم تفعيل الاشتراك وإرسال بيانات الدخول',
      email_sent:     results[0].status === 'fulfilled',
      whatsapp_sent:  results[1].status === 'fulfilled',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'خطأ في السيرفر' });
  } finally {
    client.release();
  }
});

// POST /api/students/subscriptions/activate-all — تفعيل الكل (المالك بس)
router.post('/subscriptions/activate-all', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    const { rows: pending } = await db.query(
      "SELECT id FROM subscriptions WHERE status = 'pending'"
    );
    const results = [];
    for (const sub of pending) {
      try {
        // Reuse single activation logic via internal call
        await activateSingle(sub.id, req.user.id, db);
        results.push({ id: sub.id, success: true });
      } catch (e) {
        results.push({ id: sub.id, success: false, error: e.message });
      }
    }
    res.json({ activated: results.filter(r => r.success).length, total: pending.length, results });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// GET /api/students/expiring — اشتراكات تنتهي قريباً (المالك)
router.get('/expiring', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;
    const { rows } = await db.query(`
      SELECT s.*, u.name as student_name, u.email, u.phone,
             t_user.name as teacher_name
      FROM subscriptions s
      JOIN users u ON s.student_id = u.id
      JOIN teachers t ON s.teacher_id = t.id
      JOIN users t_user ON t.user_id = t_user.id
      WHERE s.status = 'active'
        AND s.expires_at BETWEEN NOW() AND NOW() + INTERVAL '${days} days'
      ORDER BY s.expires_at ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// POST /api/students/:id/remind — إرسال تذكير تجديد
router.post('/:id/remind', authMiddleware, requireRole('owner'), async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT s.*, u.name as student_name, u.email, u.phone,
             t_user.name as teacher_name
      FROM subscriptions s
      JOIN users u ON s.student_id = u.id
      JOIN teachers t ON s.teacher_id = t.id
      JOIN users t_user ON t.user_id = t_user.id
      WHERE s.student_id = $1 AND s.status = 'active'
      ORDER BY s.expires_at DESC LIMIT 1
    `, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'لا يوجد اشتراك نشط' });

    const sub      = rows[0];
    const daysLeft = Math.ceil((new Date(sub.expires_at) - new Date()) / 86400000);

    await Promise.allSettled([
      sendRenewalReminderEmail({ to: sub.email, studentName: sub.student_name, teacherName: sub.teacher_name, daysLeft, expiresAt: sub.expires_at }),
      sub.phone ? sendRenewalReminderWhatsApp({ phone: sub.phone, studentName: sub.student_name, teacherName: sub.teacher_name, daysLeft }) : Promise.resolve(),
    ]);

    res.json({ message: 'تم إرسال التذكير' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

module.exports = router;
