const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;
const requireAuthApi = authRouter.requireAuthApi;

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

// Data APIs (all require login; 401 when not logged in). Errors: 400/401/404/500 with { error }.

// Any platform: every game on PC or PS4 has the same chance.
router.get('/any', requireAuthApi, respond.recommendAny('Videogame', false, ['PC', 'PS4']));
router.get('/any_completed', requireAuthApi, respond.recommendAny('Videogame', true, ['PC', 'PS4']));

for (const [prefix, platform, completed] of [
    ['/pc', 'PC', false],
    ['/pc_completed', 'PC', true],
    ['/ps4', 'PS4', false],
    ['/ps4_completed', 'PS4', true]
]) {
    router.get(`${prefix}/any`, requireAuthApi, respond.recommendAny('Videogame', completed, [platform]));
    router.get(`${prefix}/any/:filtertag`, requireAuthApi, respond.recommendByTag('Videogame', completed, platform));
    router.get(`${prefix}/infoVideogames`, requireAuthApi, respond.covers('Videogame', completed, platform));
    router.get(`${prefix}/:id`, requireAuthApi, respond.itemById('Videogame', completed, platform));
}

module.exports = router;
