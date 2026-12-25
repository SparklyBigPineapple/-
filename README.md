
<img width="2555" height="1378" alt="image" src="https://github.com/user-attachments/assets/274a0da2-b615-4cfd-9dfd-cc57e2f10186" />

<img width="2555" height="1382" alt="image" src="https://github.com/user-attachments/assets/770f7dd8-dedf-4470-8faa-3d701a2ef3ae" />


<img width="2555" height="1382" alt="image" src="https://github.com/user-attachments/assets/bccf6ee3-5783-4526-8937-75fb2f49ba7d" />

<img width="2555" height="1380" alt="image" src="https://github.com/user-attachments/assets/a8aa4b82-1d42-4784-8511-313bc3dbcb2c" />

<img width="2555" height="1385" alt="image" src="https://github.com/user-attachments/assets/a87ab02e-ac36-425a-b73d-17bb4c8cfd6d" />

<img width="2555" height="1378" alt="image" src="https://github.com/user-attachments/assets/1fadbe61-fef0-4c80-a2d8-521633cd315e" />

<img width="2555" height="1385" alt="image" src="https://github.com/user-attachments/assets/ac60d47b-e02f-4493-bb6f-eb94ec82e835" />

<img width="2555" height="1384" alt="image" src="https://github.com/user-attachments/assets/652e3f1a-078e-46f2-8af7-41c27c3442a8" />

<img width="2555" height="1382" alt="image" src="https://github.com/user-attachments/assets/ebddee5c-887c-4a70-84af-99276c2c9dee" />


# Personal Project Hub

个人项目展示与管理一体化工作空间。第一版覆盖项目登记、搜索、收藏、分类、资源、本地项目、健康检查和内嵌项目浏览器。

## 启动

```powershell
npm install
npm run dev
```

前端：`http://localhost:5173`  
API：由同一开发服务器通过 `/api` 提供

初始账户：

- 邮箱：`admin@projecthub.local`
- 密码：`hub123456`

生产构建：

```powershell
npm run build
npm start
```

`npm start` 只读取受控的 `.release/production.env`，并校验构建元数据；缺省不会回退到开发密钥。首次初始化通过 `tsx scripts/stage4-runtime.ts begin admin@projecthub.local` 从标准输入接收管理员凭据，由脚本生成 JWT 密钥；初始化命令使用进程环境提供 `HUB_BOOTSTRAP_SESSION_ID` 和 `HUB_PRODUCTION_PORT`，不将端口写入凭据。确认旧生产端口已释放后，使用同一受控会话执行 `npm start`，启动器会在端口空闲时完成一次性启动确认。部署到 HTTPS 后可通过进程环境设置 `HUB_COOKIE_SECURE=true`，使会话 Cookie 仅通过加密连接传输。

项目数据保存在 `data/project-hub.db`。可通过 `HUB_DATA_DIR`、`HUB_JWT_SECRET`、`HUB_ADMIN_EMAIL`、`HUB_ADMIN_PASSWORD` 覆盖默认配置。

## 验证

```powershell
npm test
npm run build
```

`npm test` 使用临时 SQLite 数据库验证登录、未登录拦截、项目增改删、分类与资料校验、设置持久化、生产密钥约束和 URL / SSRF 安全校验。浏览器全流程检查（需先运行 `npm start`）：

```powershell
node scripts/final-e2e-check.mjs .e2e-final http://localhost:4177
```

检查覆盖项目、分类、标签、收藏、资料、Workspace、设置、监控、归档、认证、桌面与移动端布局。测试记录使用独立前缀并在结束前核验清理，截图和结果写入指定目录。

## 技术说明

- Vue 3、TypeScript、Vite、Pinia、Vue Router
- Express、SQLite、HttpOnly JWT 会话
- 生产启动由受控启动器加载密钥并执行构建身份校验，开发模式允许本地临时密钥
- `GET /api/health` 返回应用版本、构建标识、数据库连接状态和项目计数，不返回密钥、数据库路径或内部配置
- 健康检查使用服务端 HTTP 请求并记录响应时间与历史
- 内嵌浏览器通过受限 iframe 打开项目；受第三方站点 CSP/X-Frame-Options 限制的页面会提供新窗口入口
- 项目启动命令仅作为登记信息，不执行远程 Shell 命令
- 个人显示名称、紧凑列表、项目视图和排序偏好持久化到 SQLite
