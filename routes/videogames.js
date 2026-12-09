const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;

router.get('/', requireAuth, (req, res) => {
    res.render('videogames_landing', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg')});
});

router.get('/ps4', requireAuth, (req, res) => {
    res.render('videogames', {ps4: true});
});

router.get('/pc', requireAuth, (req, res) => {
    res.render('videogames', {pc: true});
});

router.get('/ps4_completed', requireAuth, (req, res) => {
    res.render('videogames', {ps4_completed: true});
});

router.get('/pc_completed', requireAuth, (req, res) => {
    res.render('videogames', {pc_completed: true});
});

// Data APIs (all require login). Errors: 400/404/500 with { error }.

// Any platform: picks PC or PS4 at random, falls back to the other if it has no items.
router.get('/any', requireAuth, respond.recommendAny('Videogame', false, ['PC', 'PS4']));
router.get('/any_completed', requireAuth, respond.recommendAny('Videogame', true, ['PC', 'PS4']));

for (const [prefix, platform, completed] of [
    ['/pc', 'PC', false],
    ['/pc_completed', 'PC', true],
    ['/ps4', 'PS4', false],
    ['/ps4_completed', 'PS4', true]
]) {
    router.get(`${prefix}/any`, requireAuth, respond.recommendAny('Videogame', completed, [platform]));
    router.get(`${prefix}/any/:filtertag`, requireAuth, respond.recommendByTag('Videogame', completed, platform));
    router.get(`${prefix}/infoVideogames`, requireAuth, respond.covers('Videogame', completed, platform));
    router.get(`${prefix}/:id`, requireAuth, respond.itemById('Videogame', completed, platform));
}

module.exports = router;
