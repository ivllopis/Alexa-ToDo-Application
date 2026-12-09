const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;
const requireAuthApi = authRouter.requireAuthApi;

router.get('/', requireAuth, (req, res) => {
    res.render('books', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), books: true});
});

router.get('/completed', requireAuth, (req, res) => {
    res.render('books', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), books_completed: true});
});

// Data APIs (all require login; 401 when not logged in). Errors: 400/401/404/500 with { error }.
router.get('/any', requireAuthApi, respond.recommendAny('Book', false));
router.get('/completed/any', requireAuthApi, respond.recommendAny('Book', true));

router.get('/infoBooks', requireAuthApi, respond.covers('Book', false));
router.get('/completed/infoBooks', requireAuthApi, respond.covers('Book', true));

router.get('/:id', requireAuthApi, respond.itemById('Book', false));
router.get('/completed/:id', requireAuthApi, respond.itemById('Book', true));

router.get('/any/:filtertag', requireAuthApi, respond.recommendByTag('Book', false));
router.get('/completed/any/:filtertag', requireAuthApi, respond.recommendByTag('Book', true));

module.exports = router;
