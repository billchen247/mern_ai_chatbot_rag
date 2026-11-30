import { z } from 'zod';
import { COOKIES, clearAuthCookies, setAuthCookies } from '../middleware/security';
import { User } from '../models';
import { toUserDto } from '../services/dto';
import { AppError } from '../utils/errors';
const registerSchema = z.object({
    email: z.email().max(254),
    password: z.string().min(8, 'password must be at least 8 characters').max(128),
    name: z.string().trim().min(1).max(80),
});
const loginSchema = z.object({ email: z.email(), password: z.string().min(1).max(128) });
export function authController(cfg, auth) {
    return {
        async register(req, res) {
            const { email, password, name } = registerSchema.parse(req.body);
            const user = await auth.register(email, password, name);
            setAuthCookies(res, cfg, await auth.startSession(String(user._id)));
            res.status(201).json({ user: toUserDto(user) });
        },
        async login(req, res) {
            const { email, password } = loginSchema.parse(req.body);
            const user = await auth.authenticate(email, password);
            setAuthCookies(res, cfg, await auth.startSession(String(user._id)));
            res.json({ user: toUserDto(user) });
        },
        async refresh(req, res) {
            try {
                const session = await auth.rotate(req.cookies?.[COOKIES.refresh]);
                setAuthCookies(res, cfg, session);
                res.json({ ok: true });
            }
            catch (err) {
                if (err instanceof AppError)
                    clearAuthCookies(res, cfg);
                throw err;
            }
        },
        async logout(req, res) {
            await auth.logout(req.cookies?.[COOKIES.refresh]);
            clearAuthCookies(res, cfg);
            res.json({ ok: true });
        },
        async me(req, res) {
            const user = await User.findById(req.userId).lean();
            if (!user)
                throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
            res.json({ user: toUserDto(user) });
        },
    };
}
