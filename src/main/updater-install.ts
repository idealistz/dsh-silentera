import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { log } from './logger'

export interface InstallResult {
  launched: boolean
  message: string
}

/**
 * Real install step: run the verified installer we just downloaded and quit the
 * shell so the installer can replace its files. Windows (NSIS) runs silent with
 * /S; macOS and Linux packages cannot self-replace, so the user sees the file path.
 */
export function installUpdate(dataRoot: string, filePath: string, platform: NodeJS.Platform = process.platform): InstallResult {
  const updatesDir = resolve(join(dataRoot, 'updates'))
  const target = resolve(filePath)
  if (!target.startsWith(updatesDir) || !existsSync(target)) return { launched: false, message: '安装包路径无效' }
  if (platform !== 'win32') return { launched: false, message: '当前平台不支持自动安装，请手动运行：' + target }
  if (process.env['PORTABLE_EXECUTABLE_DIR'] !== undefined) return { launched: false, message: '便携版请手动更新：从发布页下载新的安装包并替换当前文件夹。' }
  try {
    const child = spawn(target, ['/S'], { detached: true, stdio: 'ignore' })
    child.unref()
    log('update', 'installer launched: ' + target)
    return { launched: true, message: '已启动安装程序，应用将退出并完成安装' }
  } catch (error) {
    return { launched: false, message: '启动安装程序失败：' + (error as Error).message }
  }
}