const router  = require('express').Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const db      = require('../db');
const { authMiddleware } = require('../middleware/auth');

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'الإيميل والباسورد مطلوبين' });

    const { rows } = await db.query(
      'SELECT * FROM users WHERE email = $1 AND is_active = true',
      [email.toLowerCase().trim()]
    );
    const user = rows[0];

    if (!user) return res.status(401).json({ error: 'بيانات خاطئة' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'بيانات خاطئة' });

    // Get teacher_id if teacher
    let teacherId = null;
    if (user.role === 'teacher') {
      const t = await db.query('SELECT id FROM teachers WHERE user_id = $1', [user.id]);
      teacherId = t.rows[0]?.id || null;
    }

    // Get subscription info if student
    let subscription = null;
    if (user.role === 'student') {
      const s = await db.query(`
        SELECT s.*, t.id as teacher_id, u.name as teacher_name
        FROM subscriptions s
        JOIN teachers t ON s.teacher_id = t.id
        JOIN users u ON t.user_id = u.id
        WHERE s.student_id = $1 AND s.status = 'active'
        ORDER BY s.expires_at DESC LIMIT 1
      `, [user.id]);
      subscription = s.rows[0] || null;
    }

    const token = jwt.sign(
      { id: user.id, role: user.role, name: user.name, teacherId },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    res.json({
      token,
      user: {
        id:       user.id,
        name:     user.name,
        email:    user.email,
        role:     user.role,
        avatar:   user.avatar,
        teacherId,
        subscription,
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// GET /api/auth/me
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT id, name, email, phone, role, avatar, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'المستخدم غير موجود' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// PUT /api/auth/change-password
router.put('/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'بيانات ناقصة' });
    if (newPassword.length < 8) return res.status(400).json({ error: 'الباسورد الجديد 8 حروف على الأقل' });

    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const valid = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!valid) return res.status(400).json({ error: 'الباسورد الحالي خاطئ' });

    const hash = await bcrypt.hash(newPassword, 10);
    await db.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, req.user.id]);
    res.json({ message: 'تم تغيير الباسورد بنجاح' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

module.exports = router;
