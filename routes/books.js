const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;

router.get('/', requireAuth, (req, res) => {
    res.render('books', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), books: true});
});

router.get('/completed', requireAuth, (req, res) => {
    res.render('books', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), books_completed: true});
});

// Data APIs (all require login). Errors: 400/404/500 with { error }.
router.get('/any', requireAuth, respond.recommendAny('Book', false));
router.get('/completed/any', requireAuth, respond.recommendAny('Book', true));

router.get('/infoBooks', requireAuth, respond.covers('Book', false));
router.get('/completed/infoBooks', requireAuth, respond.covers('Book', true));

router.get('/:id', requireAuth, respond.itemById('Book', false));
router.get('/completed/:id', requireAuth, respond.itemById('Book', true));

router.get('/any/:filtertag', requireAuth, respond.recommendByTag('Book', false));
router.get('/completed/any/:filtertag', requireAuth, respond.recommendByTag('Book', true));

module.exports = router;
