// update.js
import * as Constants from './constants.js';
import { Logger, LogCategory } from './logger.js';
// 引入酒馆核心工具函数，用于生成合法的请求头（包含 CSRF Token）
import { getRequestHeaders } from '../../../../script.js';

// 远程仓库配置
const REPO_ROOT = "https://raw.githubusercontent.com/uhhhh15/QR/main";
const MANIFEST_URL = `${REPO_ROOT}/manifest.json`;
export const REINSTALL_GIT_URL = "https://gitee.com/dahe-kan/qr.git";

const KEY_LAST_CHECK = `${Constants.EXTENSION_NAME}_last_update_check`;
const KEY_UPDATE_INFO = `${Constants.EXTENSION_NAME}_update_info`;

const EXTENSIONS_URL_MARKER = '/scripts/extensions/';
const GENERIC_ST_SERVER_ERROR = 'Internal Server Error. Check the server logs for more details.';

/**
 * 从当前模块的 URL（import.meta.url）精准解析自身在 /scripts/extensions/ 下的相对路径。
 * 兼容：
 * - 任意大小写/自定义文件夹名（如 third-party/QR、third-party/qr、third-party/my-qr）
 * - 反向代理子路径（如 /st/scripts/extensions/third-party/qr/update.js）
 * - URL 编码字符（空格、中文目录名）及查询参数/哈希
 *
 * @param {string} [moduleUrl]
 * @returns {string | null} 例如 "third-party/QR"、"third-party/qr" 或系统目录名；无法解析时返回 null
 */
export function extractExtensionPathFromUrl(moduleUrl = import.meta.url) {
    try {
        if (!moduleUrl || typeof moduleUrl !== 'string') return null;
        const dirUrl = new URL('.', moduleUrl);
        const pathname = dirUrl.pathname;
        const markerIndex = pathname.lastIndexOf(EXTENSIONS_URL_MARKER);
        if (markerIndex === -1) return null;

        const rawRelative = pathname
            .slice(markerIndex + EXTENSIONS_URL_MARKER.length)
            .replace(/^\/+|\/+$/g, '');
        if (!rawRelative) return null;

        const segments = rawRelative
            .split('/')
            .filter(Boolean)
            .map(seg => {
                try {
                    return decodeURIComponent(seg);
                } catch {
                    return seg;
                }
            });

        if (segments[0] === 'third-party') {
            if (segments.length < 2 || !segments[1]) return null;
            return `third-party/${segments[1]}`;
        }

        return segments[0] || null;
    } catch {
        return null;
    }
}

/**
 * 直接通过 import.meta.url 读取当前运行实例自身的 manifest.json（无缓存）
 */
async function readOwnDiskManifest() {
    try {
        const manifestUrl = new URL('./manifest.json', import.meta.url);
        manifestUrl.searchParams.set('t', Date.now().toString());
        const res = await fetch(manifestUrl.href, { cache: 'no-store' });
        if (res.ok) {
            return await res.json();
        }
    } catch (e) {
        Logger.warn(LogCategory.UPDATE, '通过 import.meta.url 读取自身 manifest.json 失败', e);
    }
    return null;
}

function encodeExtensionPath(folderPath) {
    return String(folderPath ?? '')
        .split('/')
        .map(seg => encodeURIComponent(seg))
        .join('/');
}

/**
 * 精准定位当前运行实例对应的酒馆扩展条目（folderPath / shortName / isGlobal）。
 * 优先使用 import.meta.url 与 /api/extensions/discover 交叉校验，确保不会误操作同名或副本目录。
 *
 * @param {{ strict?: boolean, moduleUrl?: string }} [options]
 * @returns {Promise<{
 *   ok: boolean,
 *   code?: string,
 *   httpStatus?: number | null,
 *   message?: string,
 *   folderPath?: string,
 *   shortName?: string,
 *   isGlobal?: boolean,
 *   type?: string,
 *   locatedBy?: string
 * }>}
 */
export async function resolveSelfExtensionInfo(options = {}) {
    const { strict = false, moduleUrl = import.meta.url } = options;
    const selfPath = extractExtensionPathFromUrl(moduleUrl);

    let extensions;
    try {
        const discoverResponse = await fetch('/api/extensions/discover', { cache: 'no-store' });
        if (!discoverResponse.ok) {
            return {
                ok: false,
                code: 'DISCOVER_FAILED',
                httpStatus: discoverResponse.status,
                message: `HTTP ${discoverResponse.status}`
            };
        }
        extensions = await discoverResponse.json();
    } catch (error) {
        Logger.error(LogCategory.UPDATE, '调用 /api/extensions/discover 失败', error);
        return {
            ok: false,
            code: 'NETWORK_ERROR',
            httpStatus: null,
            message: error?.message || String(error)
        };
    }

    if (!Array.isArray(extensions)) {
        return { ok: false, code: 'DISCOVER_FAILED', httpStatus: null, message: 'Invalid discover response' };
    }

    let matched = null;
    let locatedBy = '';

    if (selfPath) {
        // 1. 优先精确匹配 import.meta.url 解析出的路径（与酒馆 discover 返回的 ext.name 严格一致）
        matched = extensions.find(ext => ext && ext.name === selfPath) || null;
        if (matched) {
            locatedBy = 'meta_url';
        } else {
            // 2. 兼容大小写不敏感文件系统（如 Windows），仅在唯一命中时采用
            const lowerSelf = selfPath.toLowerCase();
            const ciMatches = extensions.filter(ext => ext && typeof ext.name === 'string' && ext.name.toLowerCase() === lowerSelf);
            if (ciMatches.length === 1) {
                matched = ciMatches[0];
                locatedBy = 'meta_url_ci';
            } else if (ciMatches.length > 1) {
                Logger.error(LogCategory.UPDATE, `扩展路径大小写匹配出现多个候选: ${ciMatches.map(x => x.name).join(', ')}`);
                return { ok: false, code: 'AMBIGUOUS', httpStatus: null };
            } else {
                // 已从 import.meta.url 解析出明确路径，但服务端 discover 列表中不存在该目录：
                // 绝不回退去猜测其他目录，防止误更新/误删副本
                Logger.error(LogCategory.UPDATE, `当前运行路径 ${selfPath} 未在服务端扩展列表中找到`);
                return { ok: false, code: 'NOT_FOUND', httpStatus: null, folderPath: selfPath };
            }
        }
    } else {
        // 3. 仅在 import.meta.url 无法解析（例如非标准打包/代理环境）时回退 manifest 扫描
        const candidates = [];
        for (const ext of extensions) {
            if (!ext?.name || ext.type === 'system' || !ext.name.startsWith('third-party/')) continue;
            try {
                const res = await fetch(`/scripts/extensions/${encodeExtensionPath(ext.name)}/manifest.json`, { cache: 'no-store' });
                if (!res.ok) continue;
                const m = await res.json();
                const isQrDisplay = m?.display_name === 'QR助手';
                const isQrAuthor = m?.author === 'uhhhh15';
                if (strict ? (isQrDisplay && isQrAuthor) : isQrDisplay) {
                    candidates.push(ext);
                }
            } catch (e) {}
        }

        if (candidates.length === 1) {
            matched = candidates[0];
            locatedBy = 'manifest_fallback';
        } else if (candidates.length > 1) {
            Logger.error(LogCategory.UPDATE, `回退扫描命中多个 QR 助手目录: ${candidates.map(x => x.name).join(', ')}`);
            return { ok: false, code: 'AMBIGUOUS', httpStatus: null };
        } else {
            return { ok: false, code: 'NOT_FOUND', httpStatus: null };
        }
    }

    // 酒馆的 /api/extensions/update 与 /api/extensions/delete 仅支持 third-party 目录（local / global）
    if (matched.type === 'system' || !matched.name.startsWith('third-party/')) {
        Logger.warn(LogCategory.UPDATE, `当前插件位于非第三方目录，无法通过扩展接口操作: ${matched.name} (${matched.type})`);
        return {
            ok: false,
            code: 'NOT_THIRD_PARTY',
            httpStatus: null,
            folderPath: matched.name,
            type: matched.type
        };
    }

    const shortName = matched.name.slice('third-party/'.length);
    if (!shortName || shortName.includes('/') || shortName.includes('\\')) {
        return { ok: false, code: 'NOT_FOUND', httpStatus: null, folderPath: matched.name };
    }

    return {
        ok: true,
        folderPath: matched.name,
        shortName,
        isGlobal: matched.type === 'global',
        type: matched.type,
        locatedBy
    };
}

function clearUpdateCache() {
    try {
        localStorage.removeItem(KEY_LAST_CHECK);
        localStorage.removeItem(KEY_UPDATE_INFO);
    } catch (e) {}
}

function normalizeServerMessage(rawText) {
    const trimmed = String(rawText ?? '').trim();
    if (!trimmed || trimmed === GENERIC_ST_SERVER_ERROR) {
        return '';
    }
    return trimmed;
}

function mapHttpErrorCode(status) {
    if (status === 403) return 'FORBIDDEN';
    if (status === 404) return 'NOT_FOUND';
    if (status === 409) return 'CONFLICT';
    if (status === 500) return 'SERVER_ERROR';
    if (status === 503 || status === 504) return 'TIMEOUT';
    return 'HTTP_ERROR';
}

/**
 * 异步获取本地插件版本（优先直接通过 import.meta.url 读取自身 manifest.json）
 */
async function getLocalVersion() {
    try {
        const selfPath = extractExtensionPathFromUrl();
        const ownManifest = await readOwnDiskManifest();
        if (ownManifest && typeof ownManifest === 'object') {
            Logger.info(LogCategory.UPDATE, `发现本地插件: ${selfPath || 'self'}, 版本: ${ownManifest.version}`);
            return ownManifest.version || "No Version";
        }

        // 回退：通过精准定位结果再读取 manifest
        const located = await resolveSelfExtensionInfo();
        if (located.ok && located.folderPath) {
            const res = await fetch(`/scripts/extensions/${encodeExtensionPath(located.folderPath)}/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
                const json = await res.json();
                Logger.info(LogCategory.UPDATE, `发现本地插件(回退): ${located.folderPath}, 版本: ${json.version}`);
                return json.version || "No Version";
            }
        }

        return located.code === 'DISCOVER_FAILED' ? "Error (API)" : "Unknown";
    } catch (error) {
        Logger.error(LogCategory.UPDATE, '本地版本检查失败', error);
        return "Error";
    }
}

export function compareVersions(v1, v2) {
    if (!v1 || !v2) return 0;
    const p1 = v1.replace(/^v/, '').split('.').map(Number);
    const p2 = v2.replace(/^v/, '').split('.').map(Number);
    const len = Math.max(p1.length, p2.length);
    for (let i = 0; i < len; i++) {
        const n1 = p1[i] || 0;
        const n2 = p2[i] || 0;
        if (n1 > n2) return 1;
        if (n1 < n2) return -1;
    }
    return 0;
}

async function getRemoteVersion() {
    try {
        const response = await fetch(MANIFEST_URL + `?t=${Date.now()}`);
        if (!response.ok) return null;
        const data = await response.json();
        return data.version;
    } catch (error) {
        return null;
    }
}

export async function checkForUpdates(force = false) {
    const now = Date.now();
    const lastCheck = localStorage.getItem(KEY_LAST_CHECK);

    // 1. 每次都实时获取本地版本
    // 这一点开销很小，因为它只读取本地文件
    const localVer = await getLocalVersion();

    let remoteVer = null;
    let usedCache = false;

    // 2. 尝试获取远程版本
    // 如果不是强制刷新，且缓存未过期(24h)，则尝试从缓存中提取远程版本号
    if (!force && lastCheck && (now - parseInt(lastCheck) < 86400000)) {
        const cachedStr = localStorage.getItem(KEY_UPDATE_INFO);
        if (cachedStr) {
            try {
                const cachedObj = JSON.parse(cachedStr);
                // 我们只信任缓存里的 latestVersion，不信任它的 localVersion 或 hasUpdate
                if (cachedObj && cachedObj.latestVersion && cachedObj.latestVersion !== "Check Failed") {
                    remoteVer = cachedObj.latestVersion;
                    usedCache = true;
                }
            } catch (e) {
                // JSON 解析失败，忽略缓存
            }
        }
    }

    // 3. 如果没有命中缓存（或强制刷新），则请求 GitHub API
    if (!remoteVer) {
        remoteVer = await getRemoteVersion();

        // 只有成功获取到远程版本才更新时间戳
        if (remoteVer) {
            localStorage.setItem(KEY_LAST_CHECK, now.toString());
        }
    }

    // 4. 实时进行版本比对
    // 使用“实时的 localVer”和“可能来自缓存的 remoteVer”进行比对
    const hasUpdate = (remoteVer && localVer !== "Unknown" && localVer !== "Error" && localVer !== "Error (API)")
        ? compareVersions(remoteVer, localVer) > 0
        : false;

    // 构建结果对象
    const result = {
        hasUpdate: hasUpdate,
        latestVersion: remoteVer || "Check Failed",
        localVersion: localVer, // 这里使用的是最新的本地版本
        checkedAt: usedCache ? parseInt(lastCheck || now) : now
    };

    // 5. 更新缓存内容
    // 即使我们用了缓存的 remoteVer，把最新的 result 存回去也是个好习惯
    // 这样如果用户下次刷新页面，缓存里的 localVersion 就是对的了（虽然我们上面的逻辑已经忽略了它）
    if (remoteVer) {
        localStorage.setItem(KEY_UPDATE_INFO, JSON.stringify(result));
    }

    return result;
}

/**
 * 执行插件更新，返回结构化结果以便 UI 精确反馈原因。
 *
 * @param {string | null} [expectedLatestVersion] 期望更新到的最新版本号，用于识别“远端镜像未同步导致假最新”
 */
export async function performUpdate(expectedLatestVersion = null) {
    try {
        const located = await resolveSelfExtensionInfo();
        if (!located.ok) {
            Logger.error(LogCategory.UPDATE, `无法定位自身扩展目录，更新中止: ${located.code}`, located);
            return {
                ok: false,
                code: located.code,
                httpStatus: located.httpStatus ?? null,
                extensionInfo: located.folderPath ? located : null,
                shortCommitHash: null,
                isUpToDate: false,
                diskVersion: null,
                serverMessage: located.message || '',
                isManagedByPlugin: false
            };
        }

        Logger.info(LogCategory.UPDATE, `正在更新扩展: ${located.folderPath} (type=${located.type}, via=${located.locatedBy})`);

        const response = await fetch('/api/extensions/update', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                extensionName: located.shortName,
                global: located.isGlobal
            })
        });

        const isManagedByPlugin = Boolean(response.headers?.get('X-Baibaoku-Extension-Op'));
        const rawText = await response.text().catch(() => '');

        if (!response.ok) {
            const code = mapHttpErrorCode(response.status);
            const serverMessage = normalizeServerMessage(rawText);
            Logger.error(LogCategory.UPDATE, `扩展更新失败: HTTP ${response.status} (${code})`, rawText);
            return {
                ok: false,
                code,
                httpStatus: response.status,
                extensionInfo: located,
                shortCommitHash: null,
                isUpToDate: false,
                diskVersion: null,
                serverMessage,
                isManagedByPlugin
            };
        }

        let data = null;
        try {
            data = rawText ? JSON.parse(rawText) : null;
        } catch (e) {}

        const isUpToDate = Boolean(data?.isUpToDate);
        const shortCommitHash = typeof data?.shortCommitHash === 'string' ? data.shortCommitHash : null;
        const diskManifest = await readOwnDiskManifest();
        const diskVersion = diskManifest?.version || null;

        if (isUpToDate) {
            // 酒馆报告“已是最新”，核对磁盘上的 manifest.json 版本号：
            // 若仍低于目标版本，说明本地绑定的远程仓库/镜像尚未同步或分支不一致
            if (expectedLatestVersion && expectedLatestVersion !== 'Check Failed' && expectedLatestVersion !== 'Unknown'
                && diskVersion && compareVersions(expectedLatestVersion, diskVersion) > 0) {
                Logger.warn(LogCategory.UPDATE, `服务端返回已是最新，但磁盘版本 (${diskVersion}) 仍低于最新版本 (${expectedLatestVersion})`);
                return {
                    ok: false,
                    code: 'STALE_REMOTE',
                    httpStatus: response.status,
                    extensionInfo: located,
                    shortCommitHash,
                    isUpToDate: true,
                    diskVersion,
                    serverMessage: '',
                    isManagedByPlugin
                };
            }

            clearUpdateCache();
            Logger.info(LogCategory.UPDATE, `扩展本地文件已是最新: ${diskVersion || shortCommitHash || ''}`);
            return {
                ok: true,
                code: 'ALREADY_UP_TO_DATE',
                httpStatus: response.status,
                extensionInfo: located,
                shortCommitHash,
                isUpToDate: true,
                diskVersion,
                serverMessage: '',
                isManagedByPlugin
            };
        }

        clearUpdateCache();
        Logger.info(LogCategory.UPDATE, `扩展更新成功: ${located.folderPath} -> ${shortCommitHash || diskVersion || 'latest'}`);
        return {
            ok: true,
            code: 'UPDATED',
            httpStatus: response.status,
            extensionInfo: located,
            shortCommitHash,
            isUpToDate: false,
            diskVersion,
            serverMessage: '',
            isManagedByPlugin
        };
    } catch (e) {
        Logger.error(LogCategory.UPDATE, '更新请求发生异常', e);
        return {
            ok: false,
            code: 'NETWORK_ERROR',
            httpStatus: null,
            extensionInfo: null,
            shortCommitHash: null,
            isUpToDate: false,
            diskVersion: null,
            serverMessage: e?.message || String(e),
            isManagedByPlugin: false
        };
    }
}

/**
 * 严格定位自身目录并调用酒馆原生删除接口。
 * 绝不在目标不唯一或非第三方目录时执行删除。
 */
export async function performDelete() {
    try {
        const located = await resolveSelfExtensionInfo({ strict: true });
        if (!located.ok) {
            Logger.error(LogCategory.UPDATE, `无法严格定位自身扩展目录，取消删除: ${located.code}`, located);
            return {
                ok: false,
                code: located.code,
                httpStatus: located.httpStatus ?? null,
                extensionInfo: located.folderPath ? located : null,
                serverMessage: located.message || ''
            };
        }

        Logger.info(LogCategory.UPDATE, `正在删除扩展: ${located.folderPath} (type=${located.type}, via=${located.locatedBy})`);

        const response = await fetch('/api/extensions/delete', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                extensionName: located.shortName,
                global: located.isGlobal
            })
        });

        const rawText = await response.text().catch(() => '');

        if (!response.ok) {
            const code = mapHttpErrorCode(response.status);
            const serverMessage = normalizeServerMessage(rawText);
            Logger.error(LogCategory.UPDATE, `扩展删除失败: HTTP ${response.status} (${code})`, rawText);
            return {
                ok: false,
                code,
                httpStatus: response.status,
                extensionInfo: located,
                serverMessage
            };
        }

        clearUpdateCache();
        Logger.info(LogCategory.UPDATE, `扩展已删除: ${located.folderPath}`);
        return {
            ok: true,
            code: 'DELETED',
            httpStatus: response.status,
            extensionInfo: located,
            serverMessage: rawText
        };
    } catch (e) {
        Logger.error(LogCategory.UPDATE, '删除请求发生异常', e);
        return {
            ok: false,
            code: 'NETWORK_ERROR',
            httpStatus: null,
            extensionInfo: null,
            serverMessage: e?.message || String(e)
        };
    }
}

