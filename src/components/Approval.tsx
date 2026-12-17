import { Form, Input, Modal } from 'antd';
import { useRef, useState } from 'react';

/**
 * Menejer tasdig'i (14.9). Server 403 + fields.approval qaytarsa, menejer login+PIN so'raladi
 * va amal shu tasdiq bilan qayta yuboriladi.
 */
export function useApproval() {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const resolver = useRef<(v: { username: string; pin: string } | null) => void>(null);
  const ask = () => new Promise<{ username: string; pin: string } | null>((res) => { resolver.current = res; form.resetFields(); setOpen(true); });
  const close = (v: any) => { setOpen(false); resolver.current?.(v); };
  const modal = (
    <Modal open={open} title="Menejer tasdig'i kerak" okText="Tasdiqlash" cancelText="Bekor" onCancel={() => close(null)}
      onOk={() => form.validateFields().then(close)} destroyOnHidden>
      <Form form={form} layout="vertical" autoComplete="off">
        <Form.Item name="username" label="Menejer logini" rules={[{ required: true }]}><Input autoFocus /></Form.Item>
        <Form.Item name="pin" label="PIN" rules={[{ required: true }]}><Input.Password inputMode="numeric" /></Form.Item>
      </Form>
    </Modal>
  );
  /** fn(approval?) ni chaqiradi; kerak bo'lsa tasdiq so'rab qayta urinadi. */
  async function withApproval<T>(fn: (approval?: any) => Promise<T>): Promise<T | null> {
    try { return await fn(); } catch (e: any) {
      if (e.status === 403 && e.fields?.approval) {
        const a = await ask();
        if (!a) return null;
        return fn(a);
      }
      throw e;
    }
  }
  return { modal, withApproval };
}
