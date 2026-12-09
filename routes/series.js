const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;

router.get('/', requireAuth, (req, res) => {
    res.render('series', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), series: true});
});

router.get('/completed', requireAuth, (req, res) => {
    res.render('series', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), series_completed: true});
});

// Data APIs (all require login). Errors: 400/404/500 with { error }.
router.get('/any', requireAuth, respond.recommendAny('Serie', false));
router.get('/completed/any', requireAuth, respond.recommendAny('Serie', true));

router.get('/infoSeries', requireAuth, respond.covers('Serie', false));
router.get('/completed/infoSeries', requireAuth, respond.covers('Serie', true));

router.get('/:id', requireAuth, respond.itemById('Serie', false));
router.get('/completed/:id', requireAuth, respond.itemById('Serie', true));

router.get('/any/:filtertag', requireAuth, respond.recommendByTag('Serie', false));
router.get('/completed/any/:filtertag', requireAuth, respond.recommendByTag('Serie', true));

module.exports = router;
