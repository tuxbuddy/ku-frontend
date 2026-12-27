import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { resetUserPassword } from '#/api/core/auth';

export async function promptPasswordReset(uid: string, username: string) {
  let password: string;
  try {
    const { value } = await ElMessageBox.prompt(
      `为用户「${username}」设置新密码`,
      '重置密码',
      {
        cancelButtonText: '取消',
        confirmButtonText: '确认重置',
        inputErrorMessage: '请输入新密码',
        inputPattern: /\S/,
        inputType: 'password',
      },
    );
    password = value;
  } catch {
    return false;
  }
  try {
    await resetUserPassword(uid, password);
    ElMessage.success('密码已重置');
    return true;
  } catch (error: any) {
    ElMessage.error(error?.message ?? '重置密码失败');
    return false;
  }
}
