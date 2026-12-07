import React, { useState, useEffect, useCallback } from 'react';
import { Table, Tag, Input, Button, Card, message, Typography, Space, Tooltip, Spin, Select } from 'antd';
import {
  SearchOutlined,
  EyeOutlined,
  ReloadOutlined,
  TransactionOutlined,
  DownloadOutlined,
  PrinterOutlined,
} from '@ant-design/icons';
import api from '../api';
import OrderDetailsDrawer from '../components/OrderDetailsDrawer';
import { formatIst, formatInr, getKotCode, getOrderType, getPaymentType } from '../utils/orderFields';
import { formatApiError } from '../utils/formatApiError';
import { printOrderBill } from '../utils/billPrint';
import { useDashboardPeriod } from '../context/DashboardPeriodContext';
import { useStoreView } from '../context/StoreViewContext';
import { downloadCsv, toCsv } from '../utils/csv';
import { brand } from '../theme';

function toApiSortBy(field) {
  if (field === 'amount' || field === 'total_amount') return 'amount';
  return 'created_at';
}

const { Title, Text } = Typography;
const { Option } = Select;

const TransactionsPage = () => {
  const { period, periodLabel, fromDate, toDate } = useDashboardPeriod();
  const { isMultiStore, selectedStoreCodes } = useStoreView();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [searchText, setSearchText] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [printingId, setPrintingId] = useState(null);
  const [sortField, setSortField] = useState('created_at');
  const [sortOrder, setSortOrder] = useState('desc');
  const [filters, setFilters] = useState({
    payment_method: undefined,
    payment_status: undefined,
    order_type: undefined,
    kds_status: undefined,
    terminal_id: '',
  });

  const fetchData = useCallback(
    async (page = 1, pageSize = 20, search = '', sort = 'created_at', dir = 'desc') => {
      setLoading(true);
      try {
        const params = {
          page: page - 1,
          size: pageSize,
          sortBy: toApiSortBy(sort),
          sortDir: dir,
          period,
          from_date: period === 'custom_range' ? fromDate : undefined,
          to_date: period === 'custom_range' ? toDate : undefined,
        };
        if (!isMultiStore) {
          params.payment_status = filters.payment_status || 'COMPLETED';
        } else {
          params.active_only = true;
          params.payment_status = filters.payment_status || 'COMPLETED';
          if (selectedStoreCodes.length > 0) {
            params.store_codes = selectedStoreCodes.join(',');
          }
        }
        
        if (filters.payment_method) params.payment_method = filters.payment_method;
        if (filters.order_type) params.order_type = filters.order_type;
        if (filters.kds_status) params.kds_status = filters.kds_status;
        if (filters.terminal_id) params.terminal_id = filters.terminal_id;

        if (search && String(search).trim()) {
          params.search = String(search).trim();
        }
        const endpoint = isMultiStore ? '/admin/transactions' : '/orders/';
        const response = await api.get(endpoint, { params });
        const content = response.data.content || [];
        setData(
          content.map((row) => ({
            ...row,
            // Multi-store rows (/admin/transactions) name it orderId.
            orderRefId: row.orderRefId || row.orderId || row.order_id || row.id || '—',
            createdAt: row.createdAt || row.created_at,
            amount: row.amount ?? row.total_amount ?? row.totalAmount ?? 0,
          }))
        );
        setPagination({
          current: page,
          pageSize,
          total: response.data.totalElements ?? 0,
        });
      } catch (error) {
        console.error('Fetch orders failed', error);
        message.error(formatApiError(error));
        setData([]);
      } finally {
        setLoading(false);
      }
    },
    [period, fromDate, toDate, isMultiStore, selectedStoreCodes, filters]
  );

  useEffect(() => {
    fetchData(1, pagination.pageSize, searchText, sortField, sortOrder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, period, fromDate, toDate, fetchData, filters]);

  const handleTableChange = (newPagination, _filters, sorter) => {
    const sortChanged =
      sorter.field !== sortField || (sorter.order === 'ascend' ? 'asc' : 'desc') !== sortOrder;
    const pageChanged =
      newPagination.current !== pagination.current ||
      newPagination.pageSize !== pagination.pageSize;

    if (sortChanged || pageChanged) {
      const field = sorter.field || 'created_at';
      const order = sorter.order === 'ascend' ? 'asc' : 'desc';
      setSortField(field);
      setSortOrder(order);
      fetchData(newPagination.current, newPagination.pageSize, searchText, field, order);
    }
  };

  /** Opens the browser print dialog with this order's bill (any printer on this computer). */
  const printBill = async (record) => {
    setPrintingId(record.orderRefId);
    try {
      await printOrderBill(record);
    } catch (error) {
      console.error('Print bill failed', error);
      message.error(error?.response ? formatApiError(error) : error?.message || 'Could not print the bill');
    } finally {
      setPrintingId(null);
    }
  };

  /** Export exactly the rows on screen (current page, current filters and search). */
  const exportCsv = () => {
    if (data.length === 0) return;
    const csv = toCsv(
      [
        { title: 'Store', value: (r) => r.store_name || r.storeName || r.store_code || r.storeCode || '' },
        { title: 'Order ID', value: (r) => r.orderRefId },
        { title: 'KOT code', value: (r) => (getKotCode(r) === '—' ? '' : getKotCode(r)) },
        { title: 'Date (IST)', value: (r) => (r.createdAt ? formatIst(r.createdAt) : '') },
        { title: 'Order type', value: (r) => (getOrderType(r) === '—' ? '' : getOrderType(r)) },
        { title: 'Payment type', value: (r) => (getPaymentType(r) === '—' ? '' : getPaymentType(r)) },
        { title: 'Amount (INR)', value: (r) => (Number.isFinite(Number(r.amount)) ? Number(r.amount) : '') },
      ],
      data
    );
    const range = period === 'custom_range' && fromDate && toDate ? `${fromDate}_to_${toDate}` : period;
    const now = new Date();
    const two = (v) => String(v).padStart(2, '0');
    const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
    const pagePart = pagination.total > data.length ? `-page${pagination.current}` : '';
    downloadCsv(`ktr-transactions-${range}${pagePart}-${stamp}.csv`, csv);
    message.success(`Exported ${data.length} row${data.length === 1 ? '' : 's'}`);
  };

  const columns = [
    {
      title: 'Store',
      key: 'store',
      width: 180,
      render: (_, record) => (
        <Text style={{ color: brand.ink2, fontSize: '13px' }}>
          {record.store_name || record.storeName || record.store_code || record.storeCode || '—'}
        </Text>
      ),
    },
    {
      title: 'Order ID',
      dataIndex: 'orderRefId',
      key: 'orderRefId',
      width: 200,
      render: (id) => (
        <Text
          strong
          style={{
            fontSize: '13px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            color: brand.ink,
          }}
        >
          {id}
        </Text>
      ),
    },
    {
      title: 'KOT code',
      key: 'kot',
      width: 120,
      render: (_, record) => (
        <Text style={{ color: brand.ink2, fontSize: '13px' }}>{getKotCode(record)}</Text>
      ),
    },
    {
      title: 'Date',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 200,
      render: (text) => <Text style={{ color: brand.ink, fontSize: '13px' }}>{formatIst(text)}</Text>,
      sorter: true,
    },
    {
      title: 'Order type',
      key: 'orderType',
      width: 130,
      render: (_, record) => (
        <Tag
          style={{
            margin: 0,
            background: 'rgba(250, 119, 0, 0.1)',
            border: '1px solid rgba(250, 119, 0, 0.2)',
            color: brand.orangeInk,
            borderRadius: 6,
            fontWeight: 600,
            fontSize: '12px',
          }}
        >
          {getOrderType(record)}
        </Tag>
      ),
    },
    {
      title: 'Payment type',
      key: 'paymentType',
      width: 130,
      render: (_, record) => (
        <Text style={{ color: brand.muted, fontSize: '13px', fontWeight: 600 }}>
          {getPaymentType(record)}
        </Text>
      ),
    },
    {
      title: 'Amount',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right',
      width: 120,
      render: (amount) => (
        <Text strong style={{ color: brand.ink, fontSize: '14px' }}>
          {formatInr(amount)}
        </Text>
      ),
      sorter: true,
    },
    {
      title: '',
      key: 'action',
      width: 270,
      align: 'right',
      render: (_, record) => (
        <Space size={8}>
          <Tooltip title="Print this bill on any printer connected to this computer">
            <Button
              icon={<PrinterOutlined />}
              loading={printingId === record.orderRefId}
              disabled={printingId !== null && printingId !== record.orderRefId}
              onClick={() => printBill(record)}
              style={{ borderRadius: 8, fontWeight: 600 }}
            >
              Print bill
            </Button>
          </Tooltip>
          <Button
            type="primary"
            icon={<EyeOutlined />}
            onClick={() => {
              setSelectedOrder(record);
              setDrawerOpen(true);
            }}
            style={{ borderRadius: 8, fontWeight: 600 }}
          >
            View details
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className="animate-fade-in" style={{ paddingBottom: 24 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          marginBottom: 24,
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <Space align="center" style={{ marginBottom: 4 }}>
            <TransactionOutlined style={{ color: brand.orangeInk }} />
            <Text
              style={{
                color: brand.orangeInk,
                fontWeight: 800,
                fontSize: '12px',
                letterSpacing: '1px',
                textTransform: 'uppercase',
              }}
            >
              Orders
            </Text>
          </Space>
          <Title level={2} style={{ margin: 0, color: brand.ink, fontSize: '28px', fontWeight: 800 }}>
            Transactions
          </Title>
          <Text type="secondary">
            Paid orders only{isMultiStore ? ' across stores' : ''} · same period as the header:{' '}
            <strong>{periodLabel}</strong> (IST). Search by order ID.
          </Text>
        </div>

          <Space size={16} wrap>
            <Input
              placeholder="Search order ID…"
              prefix={<SearchOutlined style={{ color: brand.muted }} />}
              allowClear
              style={{
                width: 320,
                height: 44,
                borderRadius: 10,
              }}
              onPressEnter={(e) => setSearchText(e.target.value)}
              onChange={(e) => {
                if (!e.target.value) setSearchText('');
              }}
            />
            <Tooltip title="Refresh">
              <Button
                icon={<ReloadOutlined />}
                onClick={() =>
                  fetchData(pagination.current, pagination.pageSize, searchText, sortField, sortOrder)
                }
                style={{ height: 44, width: 44, borderRadius: 10 }}
              />
            </Tooltip>
            <Tooltip
              title={
                pagination.total > data.length
                  ? `Exports the ${data.length} rows on this page (of ${pagination.total}). Raise rows per page to export more.`
                  : 'Exports the rows shown below'
              }
            >
              <Button
                icon={<DownloadOutlined />}
                onClick={exportCsv}
                disabled={loading || data.length === 0}
                style={{ height: 44, borderRadius: 10 }}
              >
                Export CSV
              </Button>
            </Tooltip>
          </Space>
        </div>

        <div style={{ marginBottom: 24, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Select
            placeholder="Payment Method"
            allowClear
            style={{ width: 160 }}
            onChange={(val) => setFilters((prev) => ({ ...prev, payment_method: val }))}
          >
            <Option value="QR">QR</Option>
            <Option value="CARD">Card</Option>
            <Option value="CASH">Cash</Option>
            <Option value="MANUAL">Manual</Option>
          </Select>
          <Select
            placeholder="Payment Status"
            allowClear
            style={{ width: 160 }}
            onChange={(val) => setFilters((prev) => ({ ...prev, payment_status: val }))}
          >
            <Option value="PENDING">Pending</Option>
            <Option value="COMPLETED">Completed</Option>
            <Option value="FAILED">Failed</Option>
          </Select>
          <Select
            placeholder="Order Type"
            allowClear
            style={{ width: 160 }}
            onChange={(val) => setFilters((prev) => ({ ...prev, order_type: val }))}
          >
            <Option value="DINEIN">Dine-in</Option>
            <Option value="TAKEAWAY">Takeaway</Option>
          </Select>
          <Select
            placeholder="KDS Status"
            allowClear
            style={{ width: 160 }}
            onChange={(val) => setFilters((prev) => ({ ...prev, kds_status: val }))}
          >
            <Option value="NOT_POSTED">Not Posted</Option>
            <Option value="PENDING">Pending</Option>
            <Option value="POSTED">Posted</Option>
            <Option value="FAILED">Failed</Option>
          </Select>
          <Input
            placeholder="Terminal ID"
            allowClear
            style={{ width: 160 }}
            onChange={(e) => setFilters((prev) => ({ ...prev, terminal_id: e.target.value }))}
          />
        </div>

      <Spin spinning={loading} delay={120}>
        <Card className="premium-card" styles={{ body: { padding: 8 } }}>
          <Table
            columns={columns}
            dataSource={data}
            rowKey="orderRefId"
            pagination={{
              ...pagination,
              style: { marginRight: 16 },
              showSizeChanger: true,
            }}
            onChange={handleTableChange}
            scroll={{ x: 1090 }}
          />
        </Card>
      </Spin>

      <OrderDetailsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        initialOrder={selectedOrder}
      />
    </div>
  );
};

export default TransactionsPage;
