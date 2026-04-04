const router = require('express').Router();
const db     = require('../db');
const { authMiddleware, requireRole } = require('../middleware/auth');

// GET /api/courses — كورسات المدرس (للمدرس نفسه أو الطلاب المشتركين)
router.get('/', authMiddleware, async (req, res) => {
  try {
    let rows;

    if (req.user.role === 'teacher') {
      const { rows: t } = await db.query('SELECT id FROM teachers WHERE user_id=$1', [req.user.id]);
      const result = await db.query(
        'SELECT * FROM courses WHERE teacher_id=$1 ORDER BY created_at DESC',
        [t[0]?.id]
      );
      rows = result.rows;

    } else if (req.user.role === 'student') {
      // الطالب يشوف كورسات المدرس المشترك معاه بس
      const result = await db.query(`
        SELECT c.*,
               u.name as teacher_name,
               COUNT(l.id) as lesson_count
        FROM courses c
        JOIN teachers t ON c.teacher_id = t.id
        JOIN users u ON t.user_id = u.id
        JOIN subscriptions s ON s.teacher_id = t.id AND s.student_id = $1 AND s.status = 'active'
        LEFT JOIN lessons l ON l.course_id = c.id
        WHERE c.is_active = true
        GROUP BY c.id, u.name
        ORDER BY c.created_at DESC
      `, [req.user.id]);
      rows = result.rows;

    } else {
      // Owner يشوف الكل
      const result = await db.query(`
        SELECT c.*, u.name as teacher_name, COUNT(l.id) as lesson_count
        FROM courses c
        JOIN teachers t ON c.teacher_id = t.id
        JOIN users u ON t.user_id = u.id
        LEFT JOIN lessons l ON l.course_id = c.id
        GROUP BY c.id, u.name
        ORDER BY c.created_at DESC
      `);
      rows = result.rows;
    }

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// POST /api/courses — إضافة كورس (المدرس بس)
router.post('/', authMiddleware, requireRole('teacher'), async (req, res) => {
  try {
    const { title, description, category } = req.body;
    if (!title) return res.status(400).json({ error: 'اسم الكورس مطلوب' });

    const { rows: t } = await db.query('SELECT id FROM teachers WHERE user_id=$1', [req.user.id]);
    if (!t[0]) return res.status(404).json({ error: 'المدرس غير موجود' });

    const { rows } = await db.query(
      `INSERT INTO courses (teacher_id, title, description, category)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [t[0].id, title, description, category]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// PUT /api/courses/:id — تعديل كورس
router.put('/:id', authMiddleware, requireRole('teacher', 'owner'), async (req, res) => {
  try {
    const { title, description, category, is_active } = req.body;
    await db.query(
      'UPDATE courses SET title=$1, description=$2, category=$3, is_active=$4 WHERE id=$5',
      [title, description, category, is_active, req.params.id]
    );
    res.json({ message: 'تم التعديل' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// DELETE /api/courses/:id
router.delete('/:id', authMiddleware, requireRole('teacher', 'owner'), async (req, res) => {
  try {
    await db.query('DELETE FROM courses WHERE id=$1', [req.params.id]);
    res.json({ message: 'تم الحذف' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// ── LESSONS ───────────────────────────────────────

// GET /api/courses/:id/lessons
router.get('/:id/lessons', authMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT * FROM lessons WHERE course_id=$1 ORDER BY sort_order ASC',
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// POST /api/courses/:id/lessons — إضافة درس
router.post('/:id/lessons', authMiddleware, requireRole('teacher'), async (req, res) => {
  try {
    const { title, video_url, duration, is_free, sort_order } = req.body;
    const { rows } = await db.query(
      `INSERT INTO lessons (course_id, title, video_url, duration, is_free, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.params.id, title, video_url, duration || 0, is_free || false, sort_order || 0]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

// POST /api/courses/lessons/:lessonId/complete — الطالب يكمّل درس
router.post('/lessons/:lessonId/complete', authMiddleware, requireRole('student'), async (req, res) => {
  try {
    await db.query(
      `INSERT INTO student_progress (student_id, lesson_id, completed)
       VALUES ($1, $2, true)
       ON CONFLICT (student_id, lesson_id) DO UPDATE SET completed=true, watched_at=NOW()`,
      [req.user.id, req.params.lessonId]
    );
    res.json({ message: 'تم تسجيل التقدم' });
  } catch (err) {
    res.status(500).json({ error: 'خطأ في السيرفر' });
  }
});

module.exports = router;
