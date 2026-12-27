import { requestClient } from '#/api/request';

/** 匿名品牌配置与登录页共用服务端提供的名称、页脚和标识。 */

/**
 * 终端主题（上游 ConfigBranding.terminalTheme）。
 *
 * 上游被 K8s 终端组件消费（index-8E-ewyVQ.js @1381132 的
 * getTerminalConfigFromGlobal）⇒ 属于终端域，本轮不移植，仅在这里保留类型
 * 以便响应体与原版同形。
 */
export interface BrandingTerminalTheme {
  fontColor?: string;
  fontSize?: number;
  lineHeight?: number;
  terminalTailLines?: number;
  themeName?: string;
  themeType?: string;
}

/**
 * 品牌配置（对应上游 ConfigBranding）。
 *
 * 字段顺序对齐后端 pkg/sysconf/config_login.go 的 ConfigBranding（= Java 声明序）。
 *
 * paletteId：原版 SPA **零使用**（bundle 里只有接口定义与响应体带它），
 * 这里声明但不消费，避免假装有渲染效果。
 */
export interface BrandingConfig {
  /** 页面标题（侧栏 logo 文本 + h1 + document.title）。 */
  title?: string;
  /** 调色板 id（上游零使用）。 */
  paletteId?: string;
  /** 产品名称（登录页副标题 / 欢迎语变量）。 */
  productName?: string;
  /** 页脚信息（作为文本显示）。 */
  foot?: string;
  /** 站点图标（原版是 data URI；侧栏与登录页的 logo 也用它）。 */
  favicon?: string;
  /** 全局终端主题（终端域，本轮不移植）。 */
  terminalTheme?: BrandingTerminalTheme;
  /** 是否启用 Google Analytics。 */
  gaEnabled?: boolean;
}

/**
 * 品牌配置（GET /api/anonymous.kubuddy.cn/v4/branding，匿名可读）。
 *
 * 上游未配置 SystemConfig 时 data 为 **null**（AnonymousController.java:44-49）；
 * 复刻端后端在未配置时返回默认值（pkg/sysconf/config_login.go:DefaultBranding）
 * ⇒ 这里仍按可空声明，容忍两种形态。
 */
export function getBranding() {
  return requestClient.get<BrandingConfig | null>(
    '/api/anonymous.kubuddy.cn/v4/branding',
  );
}
