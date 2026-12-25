const express = require('express');
const authController = require('../controllers/authController');
const { validate, schemas } = require('../middleware/validator');
const { protect, requireJwtOnly } = require('../middleware/auth');
const {
    loginLimiter,
    registerLimiter,
    vaultLimiter,
    patManageLimiter,
    verifyCodeLimiter
} = require('../middleware/rateLimiter');

const router = express.Router();

router.get('/captcha', authController.getCaptcha);
router.get('/verifyCode', verifyCodeLimiter, validate(schemas.sendVerificationCode, 'query'), authController.sendVerificationCode);
router.post('/register', registerLimiter, validate(schemas.userRegister, 'body'), authController.register);
router.post('/login', loginLimiter, validate(schemas.userLogin, 'body'), authController.login);
router.get('/currentUser', protect, authController.getCurrentUser);
router.put('/currentUser', protect, requireJwtOnly, validate(schemas.userUpdate, 'body'), authController.updateCurrentUser);
router.get('/vault-status', protect, requireJwtOnly, authController.getVaultStatus);
router.post('/vault-setup', protect, requireJwtOnly, vaultLimiter, authController.setupVault);
router.post('/vault-verify', protect, requireJwtOnly, vaultLimiter, authController.verifyVault);
router.post('/vault-update', protect, requireJwtOnly, vaultLimiter, authController.updateVault);
router.get('/tokens', protect, requireJwtOnly, authController.listPersonalTokens);
router.post('/tokens', protect, requireJwtOnly, patManageLimiter, validate(schemas.patCreate, 'body'), authController.createPersonalToken);
router.delete('/tokens/:id', protect, requireJwtOnly, patManageLimiter, authController.revokePersonalToken);
router.post('/logout', authController.logout);

module.exports = router;
